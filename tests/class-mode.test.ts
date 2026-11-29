import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { DEFAULT_FORMAT, resolveFormat } from "@/lib/image-settings";
import { buildIntelligoPrompt } from "@/lib/prompt-builder";
import { isPrivateAddress } from "@/lib/remote-image";
import { speakerLayout } from "@/lib/speaker-layout";
import { classModeLines, parseSpeakers } from "@/lib/speakers";

const base = {
  userPrompt: "Promo Bootcamp AI Tools for Work Productivity, kelas online",
  model: "gpt-image-2.5-sunburst",
  quality: "high" as const,
  aspectRatio: resolveFormat({ formatId: DEFAULT_FORMAT, customRatio: { width: 1, height: 1 }, autoStory: false }),
};

describe("class mode", () => {
  it("parses speakers safely and pads to the photo count", () => {
    expect(parseSpeakers('[{"name":"  Budi  ","title":"CTO"}]', 2)).toEqual([
      { name: "Budi", title: "CTO" },
      { name: "", title: "" },
    ]);
    expect(parseSpeakers("not json", 1)).toEqual([{ name: "", title: "" }]);
  });

  it("without a plate: reserves an empty area and forbids drawing people", () => {
    const text = classModeLines(2, "from 5% to 95% of the width and from 42% to 80% of the height").join("\n");
    expect(text).toMatch(/keep this area EMPTY for 2 real speaker photos/);
    expect(text).toMatch(/Do NOT draw any person/);
    expect(text).toMatch(/Do not write any speaker names/);
  });

  it("with a plate: keeps the real speakers in place and forbids other people", () => {
    const text = classModeLines(2, "x", "FIRST").join("\n");
    expect(text).toMatch(/the FIRST attached image shows the 2 real speakers/);
    expect(text).toMatch(/do not change their faces/);
    expect(text).toMatch(/Do not add any other person/);
    expect(text).toMatch(/Never copy or reproduce people from any reference/);
  });

  it("forbids invented faces when no photo is given", () => {
    const t = classModeLines(0, null).join(" ");
    expect(t).toMatch(/Do NOT draw any person/);
    expect(t).not.toMatch(/SPEAKER AREA/);
  });

  it("adds the section only in class mode, with the zone for the format", () => {
    expect(buildIntelligoPrompt(base)).not.toMatch(/CLASS \/ PROGRAM/);
    const p = buildIntelligoPrompt({ ...base, contentMode: "class", speakerCount: 2 });
    expect(p).toMatch(/CLASS \/ PROGRAM/);
    expect(p).toMatch(/SPEAKER AREA/);
  });
});

describe("speaker layout", () => {
  it("fits 1–3 cards inside the zone without overlap, and the zone avoids the logo corners", () => {
    for (const [w, h] of [
      [1600, 2000],
      [1024, 1024],
      [1088, 1920],
      [1536, 1024],
    ]) {
      for (const n of [1, 2, 3]) {
        const { zone, cards, labels } = speakerLayout(n, w, h);
        expect(cards).toHaveLength(n);
        for (const c of cards) {
          expect(c.x).toBeGreaterThanOrEqual(zone.x - 1e-9);
          expect(c.x + c.width).toBeLessThanOrEqual(zone.x + zone.width + 1e-9);
          expect(c.y + c.height).toBeLessThanOrEqual(zone.y + zone.height + 1e-9);
        }
        for (let i = 1; i < n; i++) expect(cards[i].x).toBeGreaterThan(cards[i - 1].x + cards[i - 1].width);
        for (const l of labels) expect(l.y + l.height).toBeLessThanOrEqual(zone.y + zone.height + 1e-9);
        expect(zone.y).toBeGreaterThan(0.15); // below the top logo corners
      }
    }
  });
});

describe("isPrivateAddress", () => {
  it("blocks internal ranges", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "192.168.0.5", "172.20.0.1", "169.254.169.254", "::1", "fd00::1", "::ffff:10.0.0.1"]) {
      expect(isPrivateAddress(ip)).toBe(true);
    }
    expect(isPrivateAddress("8.8.8.8")).toBe(false);
  });
});

describe("Meta Ads speaker band", () => {
  it("puts speakers opposite the app text and clear of the logo", async () => {
    const { speakerBandForCard, textZone } = await import("@/lib/text-layout");
    for (const [w, h] of [
      [1088, 1088],
      [1088, 1360],
      [1088, 1920],
    ]) {
      const bottomText = textZone("bottom", w, h, "top-left");
      const b1 = speakerBandForCard("bottom", w, h, "top-left")!;
      expect(b1.bottom).toBeLessThanOrEqual(bottomText.y);
      expect(b1.top).toBeGreaterThan(0.05);
      const topText = textZone("top", w, h, "top-left");
      const b2 = speakerBandForCard("top", w, h, "top-left")!;
      expect(b2.top).toBeGreaterThanOrEqual(topText.y + topText.height);
      expect(b2.bottom).toBeLessThanOrEqual(h / w > 1.6 ? 0.79 : 0.95);
    }
    expect(speakerBandForCard(null, 1088, 1360, null)).toBeNull();
  });

  it("adds the class section to Meta card prompts", async () => {
    const { buildMetaAdSlidePrompt } = await import("@/lib/prompt-builder");
    const { resolveFormat } = await import("@/lib/image-settings");
    const p = buildMetaAdSlidePrompt({
      sharedContext: "",
      slidePrompt: "Cover workshop Excel + AI",
      slideIndex: 1,
      totalSlides: 3,
      quality: "high",
      aspectRatio: resolveFormat({ formatId: "instagram-portrait", customRatio: { width: 4, height: 5 }, autoStory: false }),
      hasStyleAnchor: false,
      hasSizeMaster: false,
      hasReference: false,
      logoCorner: "top-left",
      textOverlay: { layout: "bottom" },
      classMode: true,
      speakerCount: 2,
    });
    expect(p).toMatch(/SPEAKER AREA/);
    expect(p).toMatch(/Do NOT draw any person/);
  });
});
