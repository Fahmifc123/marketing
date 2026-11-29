import { NextResponse, type NextRequest } from "next/server";

import {
  ValidationError,
  errorResponse,
  guardRequest,
  resolveApiKey,
  validateCarouselSlide,
  validateMetaAdField,
  validatePrompt,
  validateReferenceImage,
  validateSettings,
} from "@/lib/api";
import { isStoryPrompt } from "@/lib/content-detection";
import { getModel, PROMPT_LIMITS, resolveFormat, sizeForModel } from "@/lib/image-settings";
import { isLogoCorner } from "@/lib/logo-placement";
import { SPEAKER_LIMITS, isContentMode } from "@/lib/speakers";
import { generateImage, logSafeError, toUserFacingError } from "@/lib/openai";
import { actualImageCost, estimateImageCost } from "@/lib/pricing";
import {
  analyzeBrief,
  buildCarouselSlidePrompt,
  buildIntelligoPrompt,
  buildMetaAdSlidePrompt,
} from "@/lib/prompt-builder";
import type { GenerateSuccessResponse } from "@/types/generation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
/** High-quality generations can take several minutes. */
export const maxDuration = 300;

/**
 * Browser → /api/generate → Prompt Builder → OpenAI → browser.
 *
 * Single image: `prompt` is the marketer's brief.
 * Carousel slide: `prompt` is the carousel brief and `carousel` holds the
 * approved plan + slide number; `styleAnchor` is the approved cover.
 * Meta Ads card: `metaAd` holds the pasted prompt for one card;
 * `styleAnchor` is card 1 and `sizeMaster` is this card in the master size.
 *
 * The API key is used for this single request only. It is never stored or logged.
 */
export async function POST(request: NextRequest) {
  const denied = await guardRequest(request);
  if (denied) return denied;

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return errorResponse(400, "invalid_request", "Request tidak valid. Coba lagi.");
  }

  let parsed;
  try {
    const apiKey = resolveApiKey(form.get("apiKey"));
    const metaAd = validateMetaAdField(form.get("metaAd"));
    // Meta Ads cards carry their (longer) pasted prompt inside `metaAd`.
    const prompt = metaAd ? metaAd.slidePrompt : validatePrompt(form.get("prompt"));
    const settings = validateSettings({
      model: form.get("model"),
      quality: form.get("quality"),
      formatId: form.get("formatId"),
      customWidth: form.get("customWidth") ?? undefined,
      customHeight: form.get("customHeight") ?? undefined,
      formatExplicit: form.get("formatExplicit"),
    });
    const reference = await validateReferenceImage(form.get("referenceImage"));
    const carousel = validateCarouselSlide(form.get("carousel"));
    const styleAnchor = carousel || metaAd ? await validateReferenceImage(form.get("styleAnchor")) : null;
    const sizeMaster = metaAd ? await validateReferenceImage(form.get("sizeMaster")) : null;
    const developerMode = form.get("developerMode") === "true";
    const contentModeField = form.get("contentMode");
    const contentMode = !carousel && !metaAd && isContentMode(contentModeField) ? contentModeField : "general";
    // Speaker photos never go to the model; the browser pastes them afterwards.
    const speakerCount = contentMode === "class" ? Math.max(0, Math.min(SPEAKER_LIMITS.max, Math.floor(Number(form.get("speakerCount")) || 0))) : 0;
    // The real speakers, cut out and placed at their final position (transparent PNG/WebP).
    const speakerPlate =
      (contentMode === "class" && speakerCount > 0) || (metaAd?.classMode && metaAd.speakerCount > 0)
        ? await validateReferenceImage(form.get("speakerPlate"))
        : null;
    const logoCornerField = form.get("logoCorner");
    const logoCorner = isLogoCorner(logoCornerField) ? logoCornerField : null;

    let promptOverride: string | null = null;
    const override = form.get("promptOverride");
    if (developerMode && typeof override === "string" && override.trim().length > 0) {
      if (override.length > PROMPT_LIMITS.maxOverrideLength) {
        throw new ValidationError("invalid_prompt", "Prompt override terlalu panjang.");
      }
      promptOverride = override.trim();
    }
    parsed = {
      apiKey,
      prompt,
      settings,
      reference,
      carousel,
      metaAd,
      styleAnchor,
      sizeMaster,
      developerMode,
      promptOverride,
      logoCorner,
      contentMode,
      speakerCount,
      speakerPlate,
    };
  } catch (err) {
    if (err instanceof ValidationError) return errorResponse(400, err.code, err.message);
    return errorResponse(400, "invalid_request", "Request tidak valid. Coba lagi.");
  }

  const {
    apiKey,
    prompt,
    settings,
    reference,
    carousel,
    metaAd,
    styleAnchor,
    sizeMaster,
    developerMode,
    promptOverride,
    logoCorner,
    contentMode,
    speakerCount,
    speakerPlate,
  } = parsed;
  const model = getModel(settings.model)!;
  const format = resolveFormat({
    formatId: settings.formatId,
    customRatio: settings.customRatio,
    autoStory: !carousel && !metaAd && !settings.formatExplicit && isStoryPrompt(prompt),
  });

  const internalPrompt =
    promptOverride ??
    (metaAd
      ? buildMetaAdSlidePrompt({
          ...metaAd,
          speakerPlate: Boolean(speakerPlate),
          quality: settings.quality,
          aspectRatio: format,
          hasStyleAnchor: Boolean(styleAnchor),
          hasSizeMaster: Boolean(sizeMaster),
          hasReference: Boolean(reference),
          logoCorner,
        })
      : carousel
      ? buildCarouselSlidePrompt({
          brief: prompt,
          plan: carousel.plan,
          slideIndex: carousel.slideIndex,
          quality: settings.quality,
          aspectRatio: format,
          hasStyleAnchor: Boolean(styleAnchor),
          hasReference: Boolean(reference),
          logoCorner,
        })
      : buildIntelligoPrompt({
          userPrompt: prompt,
          model: model.id,
          quality: settings.quality,
          aspectRatio: format,
          referenceImage: reference ? { name: reference.displayName } : null,
          logoCorner,
          contentMode,
          speakerCount,
          speakerPlate: Boolean(speakerPlate),
        }));

  // Order matters: the prompts refer to "the first / second attached image".
  // Order matters: prompts refer to them as FIRST / SECOND / … attached image.
  const references = [sizeMaster, styleAnchor, speakerPlate, reference].filter((r) => r !== null);
  const slide = carousel?.plan.slides.find((s) => s.index === carousel.slideIndex);

  const startedAt = Date.now();
  try {
    const result = await generateImage({
      apiKey,
      model: model.id,
      prompt: internalPrompt,
      quality: settings.quality,
      size: sizeForModel(model.id, format.generationSize),
      references,
      signal: request.signal,
    });

    const actual = result.usage ? actualImageCost(model.id, result.usage) : null;
    const cost = actual
      ? { usd: actual.usd, estimated: false, verified: actual.verified }
      : (() => {
          const e = estimateImageCost({
            model: model.id,
            quality: result.quality,
            size: sizeForModel(model.id, format.generationSize),
            promptChars: internalPrompt.length,
            fullPrompt: true,
            referenceImages: references.length,
          });
          return { usd: e.usd, estimated: true, verified: e.verified };
        })();
    const body: GenerateSuccessResponse = {
      ok: true,
      image: { b64: result.b64, mimeType: result.mimeType },
      meta: {
        model: model.id,
        modelLabel: model.label,
        quality: result.quality,
        requestedQuality: settings.quality,
        format,
        size: result.size,
        outputFormat: result.outputFormat,
        hasReference: Boolean(reference),
        referenceName: reference?.displayName ?? null,
        promptOverride: Boolean(promptOverride),
        contentTypes: carousel || metaAd ? ["carousel"] : analyzeBrief(prompt).contentTypes,
        durationMs: Date.now() - startedAt,
        createdAt: Date.now(),
        notices: [
          ...(format.autoSelected ? ["Story terdeteksi — format otomatis memakai Instagram Story 9:16."] : []),
          ...result.notices,
        ],
        usage: result.usage,
        cost,
        ...(carousel && slide
          ? {
              carouselSlide: {
                index: slide.index,
                total: carousel.plan.slides.length,
                role: slide.role,
                styleAnchor: Boolean(styleAnchor),
              },
            }
          : {}),
      },
      ...(developerMode ? { internalPrompt } : {}),
    };
    return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    logSafeError("generate", err);
    const { status, code, message } = toUserFacingError(err);
    return errorResponse(status, code, message);
  }
}
