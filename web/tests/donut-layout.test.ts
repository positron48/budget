import { expect, test } from "vitest";
import { donutLayout } from "../lib/donut-layout";

function orientation([x, y]: number[], [a, b]: number[], [c, d]: number[]) {
  return (a - x) * (d - y) - (c - x) * (b - y);
}

function verify(values: number[], width: number) {
  const { parts, step, height, radius, candidates } = donutLayout(values, width);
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
      if (p.points.length > 3) throw Error("Too many leader bends");
      const [[x, y], [a, b]] = p.points;
      const mid = p.start + p.angle / 2;
      expect(x).toBeCloseTo(width / 2 + radius * Math.cos(mid), 7);
      expect(y).toBeCloseTo(height / 2 + radius * Math.sin(mid), 7);
      if (
        (x - width / 2) * (a - x) + (y - height / 2) * (b - y) < -1e-7 ||
        Math.abs(Math.hypot(x - width / 2, y - height / 2) - radius) > 1e-7
      )
        throw Error("Leader enters the ring");
      for (const other of labels.slice(0, i)) {
        for (let j = 1; j < p.points.length; j++)
          for (let k = 1; k < other.points.length; k++) {
            const a = p.points[j - 1],
              b = p.points[j],
              c = other.points[k - 1],
              d = other.points[k];
            if (
              orientation(a, b, c) * orientation(a, b, d) < 0 &&
              orientation(c, d, a) * orientation(c, d, b) < 0
            )
              throw Error("Crossing leaders");
          }
      }
      if (!i) return;
      const prev = labels[i - 1];
      if (p.y - prev.y < step - 1e-7) throw Error("Label collision");
    });
  }
  return candidates;
}

test("thirteen categories split 6/7 without reordering", () => {
  const values = [37, 20, 16, 7, 5, 4, 4, 4, 1, 1, 1, 0.3, 0.15];
  for (const width of [256, 390, 540, 825]) {
    verify(values, width);
    const { parts } = donutLayout(values, width);
    expect(parts[0].y).toBe(Math.min(...parts.map((p) => p.y)));
  }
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
