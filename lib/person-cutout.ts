/**
 * Removes the background from a speaker photo in the browser (MediaPipe
 * selfie multiclass segmentation, Apache-2.0). The photo never leaves the
 * device. The person's pixels are kept exactly; only the background becomes
 * transparent, and the result is cropped tightly around the person.
 */
import type { ImageSegmenter } from "@mediapipe/tasks-vision";

const WASM_BASE = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/wasm";
const MODEL_URL =
  "https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite";
/** Longest edge processed (keeps memory and time reasonable). */
const MAX_EDGE = 1600;

let segmenterPromise: Promise<ImageSegmenter> | null = null;

function segmenter(): Promise<ImageSegmenter> {
  if (!segmenterPromise) {
    segmenterPromise = (async () => {
      const { FilesetResolver, ImageSegmenter } = await import("@mediapipe/tasks-vision");
      const fileset = await FilesetResolver.forVisionTasks(WASM_BASE);
      return ImageSegmenter.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate: "CPU" },
        runningMode: "IMAGE",
        outputConfidenceMasks: true,
        outputCategoryMask: false,
      });
    })();
    segmenterPromise.catch(() => {
      segmenterPromise = null;
    });
  }
  return segmenterPromise;
}

/** Smoothstep for a soft but clean edge. */
const edge = (v: number, lo = 0.35, hi = 0.65) => {
  const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};

/**
 * Keeps only the biggest connected "person" region of the mask (drops stray
 * specks such as photo-frame edges). Pixels near it (soft edges) are kept.
 */
export function largestComponent(bg: Float32Array, w: number, h: number): Uint8Array {
  const label = new Int32Array(w * h);
  const sizes: number[] = [0];
  const stack: number[] = [];
  for (let start = 0; start < w * h; start++) {
    if (label[start] || bg[start] > 0.5) continue;
    const id = sizes.length;
    let size = 0;
    stack.push(start);
    label[start] = id;
    while (stack.length) {
      const p = stack.pop()!;
      size++;
      const x = p % w;
      const y = (p - x) / w;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) {
        if (q >= 0 && !label[q] && bg[q] <= 0.5) {
          label[q] = id;
          stack.push(q);
        }
      }
    }
    sizes.push(size);
  }
  let best = 0;
  for (let i = 1; i < sizes.length; i++) if (sizes[i] > (sizes[best] ?? 0)) best = i;
  const keep = new Uint8Array(w * h);
  // Keep the main region plus a 2px halo so anti-aliased edges survive.
  for (let p = 0; p < w * h; p++) {
    if (label[p] !== best) continue;
    const x = p % w;
    const y = (p - x) / w;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < w && ny < h) keep[ny * w + nx] = 1;
      }
    }
  }
  return keep;
}

/**
 * Returns a PNG of the person with a transparent background, cropped to the
 * person (plus a little margin). Throws when no person is found.
 */
export async function cutOutPerson(photo: Blob): Promise<Blob> {
  const bmp = await createImageBitmap(photo);
  const scale = Math.min(1, MAX_EDGE / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * scale);
  const h = Math.round(bmp.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas unavailable");
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();

  const seg = await segmenter();
  const result = seg.segment(canvas);
  const masks = result.confidenceMasks;
  if (!masks?.length) throw new Error("no mask");
  // Category 0 = background; person = 1 − background.
  const bg = masks[0];
  const mw = bg.width;
  const mh = bg.height;
  const bgData = bg.getAsFloat32Array();

  // Upsample the mask to the photo size by drawing it into a small canvas.
  const maskCanvas = document.createElement("canvas");
  maskCanvas.width = mw;
  maskCanvas.height = mh;
  const mctx = maskCanvas.getContext("2d");
  if (!mctx) throw new Error("Canvas unavailable");
  const keep = largestComponent(bgData, mw, mh);
  const mImg = mctx.createImageData(mw, mh);
  for (let i = 0; i < mw * mh; i++) {
    const a = keep[i] ? Math.round(edge(1 - bgData[i]) * 255) : 0;
    mImg.data[i * 4 + 3] = a;
  }
  mctx.putImageData(mImg, 0, 0);
  result.close();

  const big = document.createElement("canvas");
  big.width = w;
  big.height = h;
  const bctx = big.getContext("2d", { willReadFrequently: true });
  if (!bctx) throw new Error("Canvas unavailable");
  bctx.imageSmoothingEnabled = true;
  bctx.imageSmoothingQuality = "high";
  bctx.drawImage(maskCanvas, 0, 0, w, h);
  const alpha = bctx.getImageData(0, 0, w, h).data;

  const img = ctx.getImageData(0, 0, w, h);
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const a = alpha[i + 3];
      img.data[i + 3] = a;
      if (a > 40) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0 || (maxX - minX) * (maxY - minY) < w * h * 0.02) throw new Error("no person found");
  ctx.putImageData(img, 0, 0);

  const pad = Math.round(Math.max(maxX - minX, maxY - minY) * 0.02);
  const cx = Math.max(0, minX - pad);
  const cy = Math.max(0, minY - pad);
  const cw = Math.min(w, maxX + pad) - cx;
  const ch = Math.min(h, maxY + pad) - cy;
  const out = document.createElement("canvas");
  out.width = cw;
  out.height = ch;
  out.getContext("2d")?.drawImage(canvas, cx, cy, cw, ch, 0, 0, cw, ch);
  const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, "image/png"));
  if (!blob) throw new Error("Could not encode cut-out");
  return blob;
}

export interface PersonBox {
  /** Fractions of the image (0–1). */
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Finds where people are in a generated image (largest person regions,
 * left to right). Used to paste the real speakers exactly over the people the
 * image model drew. Returns [] when it cannot find `count` distinct people.
 */
export async function findPeople(image: Blob, count: number): Promise<PersonBox[]> {
  const bmp = await createImageBitmap(image);
  const scale = Math.min(1, 1024 / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bmp.width * scale);
  canvas.height = Math.round(bmp.height * scale);
  canvas.getContext("2d")?.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  const seg = await segmenter();
  const result = seg.segment(canvas);
  const bg = result.confidenceMasks?.[0];
  if (!bg) return [];
  const w = bg.width;
  const h = bg.height;
  const data = bg.getAsFloat32Array();
  result.close();

  // Connected person regions with bounding boxes.
  const label = new Int32Array(w * h);
  const regions: { size: number; minX: number; minY: number; maxX: number; maxY: number }[] = [];
  const stack: number[] = [];
  for (let start = 0; start < w * h; start++) {
    if (label[start] || data[start] > 0.5) continue;
    const r = { size: 0, minX: w, minY: h, maxX: 0, maxY: 0 };
    regions.push(r);
    const id = regions.length;
    label[start] = id;
    stack.push(start);
    while (stack.length) {
      const p = stack.pop()!;
      const x = p % w;
      const y = (p - x) / w;
      r.size++;
      if (x < r.minX) r.minX = x;
      if (x > r.maxX) r.maxX = x;
      if (y < r.minY) r.minY = y;
      if (y > r.maxY) r.maxY = y;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1]) {
        if (q >= 0 && !label[q] && data[q] <= 0.5) {
          label[q] = id;
          stack.push(q);
        }
      }
    }
  }
  const minSize = w * h * 0.01;
  const big = regions.filter((r) => r.size >= minSize).sort((a, b) => b.size - a.size);
  const toBox = (r: { minX: number; minY: number; maxX: number; maxY: number }): PersonBox => ({
    x: r.minX / w,
    y: r.minY / h,
    width: (r.maxX - r.minX + 1) / w,
    height: (r.maxY - r.minY + 1) / h,
  });
  if (big.length >= count) return big.slice(0, count).map(toBox).sort((a, b) => a.x - b.x);
  // People touching each other form one region: split it evenly.
  if (big.length === 1 && count > 1) {
    const b = toBox(big[0]);
    return Array.from({ length: count }, (_, i) => ({ ...b, x: b.x + (b.width / count) * i, width: b.width / count }));
  }
  return [];
}
