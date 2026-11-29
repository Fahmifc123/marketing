/** Class / program creatives: speaker photos are pasted in as-is, never redrawn. */
export const SPEAKER_LIMITS = { max: 3, name: 60, title: 80 } as const;

export type ContentMode = "general" | "class";

export interface SpeakerInfo {
  name: string;
  title: string;
}

export function isContentMode(v: unknown): v is ContentMode {
  return v === "general" || v === "class";
}

/** Parses the `speakers` form field: JSON [{ name, title }]. */
export function parseSpeakers(raw: unknown, count: number): SpeakerInfo[] {
  let list: unknown = [];
  if (typeof raw === "string" && raw.length <= 4000) {
    try {
      list = JSON.parse(raw);
    } catch {
      list = [];
    }
  }
  const arr = Array.isArray(list) ? list : [];
  return Array.from({ length: count }, (_, i) => {
    const s = (arr[i] ?? {}) as Record<string, unknown>;
    const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
    return { name: clean(s.name, SPEAKER_LIMITS.name), title: clean(s.title, SPEAKER_LIMITS.title) };
  });
}

/**
 * Prompt lines for class mode.
 *
 * With a speaker plate (the real, background-removed speakers already placed
 * at their final position on a transparent canvas), the model designs the
 * poster around them; the app then pastes the original photos back on top at
 * the same spot, so faces are never changed. Without one, the model leaves
 * the speaker area empty.
 */
export function classModeLines(speakerCount: number, zoneDescription: string | null, plateOrdinal: string | null = null): string[] {
  const lines = [
    "This is a promo for an Intelligo ID class / program (bootcamp, webinar, workshop or course).",
    "Lay it out like a professional class poster: clear program title, key details only if given in the brief (date, time, format, benefits), and a prominent CTA.",
    "Never copy or reproduce people from any reference or previously generated image.",
  ];
  if (speakerCount > 0 && plateOrdinal) {
    lines.push(
      `SPEAKER PLATE: the ${plateOrdinal} attached image shows the ${speakerCount} real speaker${speakerCount > 1 ? "s" : ""}, already cut out and placed at their FINAL position and size on a transparent background${zoneDescription ? ` (${zoneDescription})` : ""}.`,
      "Keep every speaker exactly where they are on the plate, at the same size and pose. Do not move, resize, mirror, redraw, retouch or restyle them, and do not change their faces, skin, hair, glasses or clothes.",
      "Design the poster around and behind them like a premium event poster: e.g. a large orange arc or glow behind the speakers, brand gradient, subtle tech/data graphics. Nothing may cover their faces.",
      "Do not add any other person, face or silhouette anywhere in the image.",
      "Leave the lower part of each speaker's body clear of text: the app adds a white name label there. Do not write any speaker names or job titles.",
      "Keep the headline, subheadline, date/time, price and CTA away from the speakers.",
    );
  } else if (speakerCount > 0 && zoneDescription) {
    lines.push(
      "Do NOT draw any person, face, hands, silhouette, presenter or speaker anywhere in the image.",
      `SPEAKER AREA: keep this area EMPTY for ${speakerCount} real speaker photo${speakerCount > 1 ? "s" : ""} that will be pasted in later: ${zoneDescription}.`,
      "Inside the speaker area: only a calm brand background (soft navy-to-blue gradient with a large orange arc or glow behind it is ideal). No text, no icons, no objects, no people, no frames or placeholder cards.",
      "Keep the headline, subheadline, date/time, price and CTA outside the speaker area.",
      "Do not write any speaker names or job titles — the app adds them.",
    );
  } else {
    lines.push("Do NOT draw any person, face, hands, silhouette, presenter or speaker anywhere in the image.");
  }
  return lines;
}
