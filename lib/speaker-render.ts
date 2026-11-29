/**
 * Pastes the real speaker photos onto the generated poster (browser canvas).
 * Photo pixels are only scaled and cropped — never redrawn — and names/titles
 * are typeset by the app, spelled exactly as entered.
 */
import { speakerLayout } from "@/lib/speaker-layout";
import { brandFont } from "@/lib/text-render";

export interface SpeakerOverlay {
  photo: Blob;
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

export async function drawSpeakers(ctx: CanvasRenderingContext2D, width: number, height: number, speakers: SpeakerOverlay[]) {
  if (!speakers.length) return;
  const layout = speakerLayout(speakers.length, width, height);
  const family = await brandFont();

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

    // Name label (only when a name or title was entered).
    const name = sp.name.trim();
    const title = sp.title.trim();
    if (!name && !title) continue;
    const l = layout.labels[i];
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
}
