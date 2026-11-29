/**
 * Pastes the real speaker photos onto the generated poster (browser canvas).
 * Photo pixels are only scaled and cropped — never redrawn — and names/titles
 * are typeset by the app, spelled exactly as entered.
 */
import { speakerLayout, type SpeakerBand } from "@/lib/speaker-layout";
import { brandFont } from "@/lib/text-render";

export interface SpeakerOverlay {
  photo: Blob;
  /** Background-removed person; when every speaker has one, they stand in the design (no cards). */
  cutout?: Blob | null;
  name: string;
  title: string;
}

const NAVY = "#023047";
const ORANGE = "#ff5400";
const MUTED = "#3d5560";

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function fitFont(ctx: CanvasRenderingContext2D, text: string, weight: number, family: string, start: number, maxWidth: number): number {
  let size = start;
  ctx.font = `${weight} ${size}px ${family}`;
  while (size > 8 && ctx.measureText(text).width > maxWidth) {
    size -= 1;
    ctx.font = `${weight} ${size}px ${family}`;
  }
  return size;
}

function drawLabel(
  ctx: CanvasRenderingContext2D,
  family: string,
  sp: SpeakerOverlay,
  l: { x: number; y: number; width: number; height: number },
  width: number,
  height: number,
) {
  const name = sp.name.trim();
  const title = sp.title.trim();
  if (!name && !title) return;
  const lx = l.x * width;
  const lw = l.width * width;
  const lh = (title && name ? l.height : l.height * 0.7) * height;
  const ly = (l.y + l.height) * height - lh;
  const pad = lh * 0.32;
  const accent = Math.max(4, lh * 0.12);

  ctx.save();
  ctx.shadowColor = "rgba(0, 20, 40, 0.3)";
  ctx.shadowBlur = lh * 0.35;
  ctx.shadowOffsetY = lh * 0.08;
  roundRect(ctx, lx, ly, lw, lh, lh / 2);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.restore();
  ctx.save();
  roundRect(ctx, lx, ly, lw, lh, lh / 2);
  ctx.clip();
  ctx.fillStyle = ORANGE;
  ctx.fillRect(lx, ly, accent, lh);
  ctx.restore();

  const textX = lx + accent + pad;
  const maxText = lw - accent - pad * 2;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  if (name && title) {
    const nameSize = fitFont(ctx, name, 800, family, lh * 0.36, maxText);
    ctx.fillStyle = NAVY;
    ctx.fillText(name, textX, ly + lh * 0.47);
    fitFont(ctx, title, 500, family, Math.min(nameSize * 0.78, lh * 0.27), maxText);
    ctx.fillStyle = MUTED;
    ctx.fillText(title, textX, ly + lh * 0.8);
  } else {
    const text = name || title;
    fitFont(ctx, text, name ? 800 : 600, family, lh * 0.45, maxText);
    ctx.fillStyle = NAVY;
    ctx.fillText(text, textX, ly + lh * 0.65);
  }
}

/**
 * Poster style: background-removed people standing side by side in the
 * speaker area, bottom-anchored, with name labels across their lower body.
 */
async function drawCutouts(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  speakers: SpeakerOverlay[],
  family: string,
  band?: SpeakerBand | null,
  withLabels = true,
  boxes?: { x: number; y: number; width: number; height: number }[] | null,
) {
  if (boxes && boxes.length === speakers.length) {
    await drawOverPeople(ctx, width, height, speakers, family, boxes, withLabels);
    return;
  }
  const { zone } = speakerLayout(speakers.length, width, height, band);
  const n = speakers.length;
  const zx = zone.x * width;
  const zw = zone.width * width;
  const zy = zone.y * height;
  const zh = zone.height * height;
  const slotW = zw / n;
  const bottom = zy + zh;
  const labelH = zh * 0.17;

  for (let i = 0; i < n; i++) {
    const bmp = await createImageBitmap(speakers[i].cutout!);
    // Person fills the area height (head near the top), bottom anchored.
    // The body ends behind the name label (hides the photo's bottom edge).
    const cut = bottom - labelH * 0.7;
    let drawH = (cut - zy) * 1.06;
    let drawW = (bmp.width / bmp.height) * drawH;
    const maxW = slotW * 1.12;
    if (drawW > maxW) {
      drawW = maxW;
      drawH = (bmp.height / bmp.width) * drawW;
    }
    const cx = zx + slotW * (i + 0.5);
    const x = cx - drawW / 2;
    const y = cut + labelH * 0.12 - drawH;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, width, cut);
    ctx.clip();
    ctx.shadowColor = "rgba(0, 15, 35, 0.45)";
    ctx.shadowBlur = drawW * 0.06;
    ctx.shadowOffsetY = drawW * 0.015;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bmp, x, y, drawW, drawH);
    ctx.restore();
    bmp.close();
  }
  for (let i = 0; withLabels && i < n; i++) {
    const lw = Math.min(slotW * 0.9, zw * 0.5);
    const cx = zone.x + zone.width * ((i + 0.5) / n);
    drawLabel(ctx, family, speakers[i], { x: cx - lw / width / 2, y: (bottom - labelH * 1.25) / height, width: lw / width, height: labelH / height }, width, height);
  }
}

/**
 * Pastes each real speaker exactly over the person the image model drew
 * (found by segmentation), so the AI design stays and only the people are
 * replaced by the original photos.
 */
async function drawOverPeople(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  speakers: SpeakerOverlay[],
  family: string,
  boxes: { x: number; y: number; width: number; height: number }[],
  withLabels: boolean,
) {
  const placed: { x: number; y: number; w: number; h: number }[] = [];
  for (let i = 0; i < speakers.length; i++) {
    const b = boxes[i];
    const bx = b.x * width;
    const by = b.y * height;
    const bw = b.width * width;
    const bh = b.height * height;
    const bmp = await createImageBitmap(speakers[i].cutout!);
    // Cover the AI person: match its height, and its width if that is larger.
    let drawH = bh * 1.04;
    let drawW = (bmp.width / bmp.height) * drawH;
    if (drawW < bw * 1.02) {
      drawW = bw * 1.04;
      drawH = (bmp.height / bmp.width) * drawW;
    }
    const x = bx + bw / 2 - drawW / 2;
    const y = by - bh * 0.03;
    ctx.save();
    ctx.shadowColor = "rgba(0, 15, 35, 0.35)";
    ctx.shadowBlur = drawW * 0.04;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bmp, x, y, drawW, drawH);
    ctx.restore();
    bmp.close();
    placed.push({ x, y, w: drawW, h: Math.min(drawH, by + bh - y) });
  }
  if (!withLabels) return;
  for (let i = 0; i < speakers.length; i++) {
    const p = placed[i];
    const labelH = Math.max(height * 0.055, Math.min(height * 0.075, p.h * 0.17));
    const lw = Math.min(Math.max(p.w * 0.95, width * 0.3), width * 0.46);
    const cx = Math.min(Math.max(p.x + p.w / 2, lw / 2 + width * 0.03), width - lw / 2 - width * 0.03);
    const ly = p.y + p.h - labelH * 1.15;
    drawLabel(ctx, family, speakers[i], { x: (cx - lw / 2) / width, y: ly / height, width: lw / width, height: labelH / height }, width, height);
  }
}

export async function drawSpeakers(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  speakers: SpeakerOverlay[],
  band?: SpeakerBand | null,
  boxes?: { x: number; y: number; width: number; height: number }[] | null,
) {
  if (!speakers.length) return;
  const family = await brandFont();
  if (speakers.every((s) => s.cutout)) {
    await drawCutouts(ctx, width, height, speakers.slice(0, 3), family, band, true, boxes);
    return;
  }
  const layout = speakerLayout(speakers.length, width, height, band);

  for (let i = 0; i < Math.min(speakers.length, layout.cards.length); i++) {
    const sp = speakers[i];
    const c = layout.cards[i];
    const x = c.x * width;
    const y = c.y * height;
    const w = c.width * width;
    const h = c.height * height;
    const radius = w * 0.06;
    const border = Math.max(3, w * 0.018);

    // Card shadow + white frame.
    ctx.save();
    ctx.shadowColor = "rgba(0, 20, 40, 0.35)";
    ctx.shadowBlur = w * 0.08;
    ctx.shadowOffsetY = w * 0.025;
    roundRect(ctx, x - border, y - border, w + border * 2, h + border * 2, radius + border);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ctx.restore();

    // Photo: cover-crop into the card, biased to the top so faces stay in.
    const bmp = await createImageBitmap(sp.photo);
    const scale = Math.max(w / bmp.width, h / bmp.height);
    const cropW = w / scale;
    const cropH = h / scale;
    const sx = (bmp.width - cropW) / 2;
    const sy = (bmp.height - cropH) * 0.2;
    ctx.save();
    roundRect(ctx, x, y, w, h, radius);
    ctx.clip();
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bmp, sx, sy, cropW, cropH, x, y, w, h);
    ctx.restore();
    bmp.close();

    drawLabel(ctx, family, sp, layout.labels[i], width, height);
  }
}

/**
 * Transparent image with the cut-out speakers at their final position (no
 * labels), sent to the image model so it designs the poster around them.
 * Same geometry as the final paste, so the originals land exactly on top.
 */
export async function renderSpeakerPlate(
  speakers: SpeakerOverlay[],
  width: number,
  height: number,
  band?: SpeakerBand | null,
): Promise<File | null> {
  if (!speakers.length || !speakers.every((s) => s.cutout)) return null;
  const scale = Math.min(1, 1024 / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  await drawCutouts(ctx, canvas.width, canvas.height, speakers.slice(0, 3), "sans-serif", band, false);
  for (const [type, q] of [
    ["image/webp", 0.9],
    ["image/png", undefined],
  ] as const) {
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, q));
    if (blob && blob.type === type && blob.size < 3.5 * 1024 * 1024) {
      return new File([blob], `speaker-plate.${type === "image/webp" ? "webp" : "png"}`, { type });
    }
  }
  return null;
}
