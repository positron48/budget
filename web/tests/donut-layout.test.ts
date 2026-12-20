import { expect, test } from "vitest";
import { donutLayout } from "../lib/donut-layout";

function verify(values: number[], width: number) {
  const { parts, step, height, candidates } = donutLayout(values, width);
  expect(parts).toHaveLength(values.length);
  expect(parts.reduce((sum, p) => sum + p.angle, 0)).toBeCloseTo(Math.PI * 2);
  for (const [i, p] of parts.entries()) {
    if (
      i &&
      (p.angle > parts[i - 1].angle || Math.abs(parts[i - 1].start + parts[i - 1].angle - p.start) > 1e-8)
    )
      throw Error("Sector order changed");
  }
  for (const side of [-1, 1]) {
    const labels = parts.filter((p) => p.side === side).sort((a, b) => a.y - b.y);
    expect(Math.abs(labels.length * 2 - parts.length)).toBeLessThanOrEqual(1);
    labels.forEach((p, i) => {
      if (!(p.y >= step / 2 - 1e-7 && p.y <= height - step / 2 + 1e-7)) throw Error("Label outside bounds");
      if (!i) return;
      const prev = labels[i - 1];
      if (p.y - prev.y < step - 1e-7) throw Error("Label collision");
      if (p.points.some((point, j) => point[1] < prev.points[j][1])) throw Error("Leader order changed");
    });
  }
  return candidates;
}

test("thirteen categories split 6/7 without reordering", () => {
  verify([37, 20, 16, 7, 5, 4, 4, 4, 1, 1, 1, 0.3, 0.15], 825);
});
test("equal, skewed and long-tail distributions across viewport sizes", () => {
  let seed = 42;
  let candidates = 0;
  for (let n = 1; n <= 24; n++) {
    for (const power of [0, 1, 4]) {
      const weights = Array.from({ length: n }, () => {
        seed = (1664525 * seed + 1013904223) >>> 0;
        return 1 + Math.round(100000 * (seed / 2 ** 32) ** power);
      }).sort((a, b) => b - a);
      for (const width of [256, 390, 540, 825]) candidates += verify(weights, width);
    }
  }
  expect(candidates).toBe(110880);
});
