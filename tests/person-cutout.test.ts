import { describe, expect, it } from "vitest";

import { largestComponent } from "@/lib/person-cutout";

describe("largestComponent", () => {
  it("keeps the person blob and drops a stray speck", () => {
    const w = 20;
    const h = 20;
    const bg = new Float32Array(w * h).fill(1);
    for (let y = 5; y < 18; y++) for (let x = 6; x < 14; x++) bg[y * w + x] = 0; // person
    bg[1 * w + 1] = 0; // speck far away
    const keep = largestComponent(bg, w, h);
    expect(keep[10 * w + 10]).toBe(1);
    expect(keep[1 * w + 1]).toBe(0);
  });
});
