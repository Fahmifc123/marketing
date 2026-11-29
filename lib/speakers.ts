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
 * Prompt lines for class mode. Speaker photos are NOT sent to the model: it
 * only leaves an empty, calm area where the app pastes the real photos and
 * name labels afterwards, so faces are never redrawn.
 */
export function classModeLines(speakerCount: number, zoneDescription: string | null): string[] {
  const lines = [
    "This is a promo for an Intelligo ID class / program (bootcamp, webinar, workshop or course).",
    "Lay it out like a professional class poster: clear program title, key details only if given in the brief (date, time, format, benefits), and a prominent CTA.",
    "Do NOT draw any person, face, hands, silhouette, presenter or speaker anywhere in the image.",
  ];
  if (speakerCount > 0 && zoneDescription) {
    lines.push(
      `SPEAKER AREA: keep this area EMPTY for ${speakerCount} real speaker photo card${speakerCount > 1 ? "s" : ""} that will be pasted in later: ${zoneDescription}.`,
      "Inside the speaker area: only a calm brand background (soft navy-to-blue gradient with a large orange arc or glow behind it is ideal). No text, no icons, no objects, no people, no frames or placeholder cards.",
      "Keep the headline, subheadline, date/time, price and CTA outside the speaker area.",
      "Do not write any speaker names or job titles — the app adds them.",
    );
  }
  return lines;
}
