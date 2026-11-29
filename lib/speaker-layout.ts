/**
 * Where speaker photo cards go on a class poster. The same geometry is used
 * to tell the image model which area to leave empty and, afterwards, to paste
 * the real photos there in the browser — so faces are never redrawn by AI.
 */

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SpeakerLayout {
  /** Whole reserved area (fractions of the image, 0–1). */
  zone: Rect;
  /** One photo card per speaker (fractions of the image). */
  cards: Rect[];
  /** Name label under each card (fractions of the image). */
  labels: Rect[];
}

const CARD_ASPECT = 3 / 4; // width / height, like a portrait photo card

/** Vertical band (fractions) to place the speaker area in, e.g. opposite the app-rendered text. */
export interface SpeakerBand {
  top: number;
  bottom: number;
}

export function speakerLayout(count: number, width: number, height: number, band?: SpeakerBand | null): SpeakerLayout {
  const n = Math.max(1, Math.min(3, count));
  const ratio = height / width;
  const isStory = ratio > 1.6;
  const isLandscape = ratio < 0.9;

  // Lower-middle band: below the headline, above the date/price strip.
  const zone: Rect = band
    ? { x: 0.05, y: band.top, width: 0.9, height: Math.max(0.15, band.bottom - band.top) }
    : isStory
    ? { x: 0.06, y: 0.4, width: 0.88, height: 0.34 }
    : isLandscape
      ? { x: 0.5, y: 0.2, width: 0.46, height: 0.66 }
      : { x: 0.05, y: 0.42, width: 0.9, height: 0.38 };

  const labelH = zone.height * 0.2;
  const gap = 0.03;
  const maxCardH = (zone.height - labelH * 0.55) ; // label overlaps the card bottom
  // Card size limited by both the zone height and the zone width shared by n cards.
  const byHeightW = (maxCardH * height * CARD_ASPECT) / width;
  const byWidthW = (zone.width - gap * (n - 1)) / n;
  const cardW = Math.min(byHeightW, byWidthW, n === 1 ? 0.42 : 1);
  const cardH = (cardW * width) / CARD_ASPECT / height;
  const totalW = cardW * n + gap * (n - 1);
  const startX = zone.x + (zone.width - totalW) / 2;
  const cardY = zone.y;

  const cards: Rect[] = [];
  const labels: Rect[] = [];
  for (let i = 0; i < n; i++) {
    const x = startX + i * (cardW + gap);
    cards.push({ x, y: cardY, width: cardW, height: cardH });
    const lw = Math.min(cardW * 1.12, n === 1 ? cardW * 1.3 : cardW + gap * 0.9);
    labels.push({ x: x + (cardW - lw) / 2, y: cardY + cardH - labelH * 0.55, width: lw, height: labelH });
  }
  return { zone, cards, labels };
}

const pct = (n: number) => `${Math.round(n * 100)}%`;

/** Plain-language description of the reserved area for the image prompt. */
export function describeSpeakerZone(count: number, width: number, height: number, band?: SpeakerBand | null): string {
  const { zone } = speakerLayout(count, width, height, band);
  return `from ${pct(zone.x)} to ${pct(zone.x + zone.width)} of the width and from ${pct(zone.y)} to ${pct(zone.y + zone.height)} of the height`;
}
