const tau = 2 * Math.PI;
const vertical = Math.PI / 2;

type Arc = { index: number; angle: number; start: number; mid: number };
type Slot = Arc & { side: number; y: number };

// Angles are clockwise, in input order. Turning the whole ring preserves rank.
// At each vertical crossing exactly one midpoint switches banks. Sampling every
// interval as well as a 1-degree grid finds balanced layouts even for tiny slices.
export function donutLayout(values: number[], width: number, size = 260) {
  const compact = width < 540;
  const radius = Math.min(size / 2, width * (compact ? 0.173 : 0.185));
  const lead = Math.min(width * 0.091, 72);
  const dot = radius + lead;
  const step = compact ? 52 : 36;
  const total = values.reduce((a, b) => a + b, 0);
  let start = 0;
  const arcs = values.map((value, index) => {
    const angle = (tau * value) / total;
    const arc = { index, angle, start, mid: start + angle / 2 };
    start += angle;
    return arc;
  });
  const cuts = arcs.map((a) => (vertical - a.mid + tau) % Math.PI).sort((a, b) => a - b);
  const turns = Array.from({ length: 180 }, (_, i) => (i * Math.PI) / 180);
  cuts.forEach((v, i) => turns.push((v + (cuts[i + 1] ?? cuts[0] + Math.PI)) / 2));
  let best: Slot[] = [];
  let bestScore = Infinity;
  const height = Math.ceil(Math.max(radius * 2 + 30, Math.ceil(arcs.length / 2) * step, 152));
  const cy = height / 2;
  for (const turn of turns)
    for (const half of [0, Math.PI]) {
      const rotation = ((turn + half + vertical) % tau) - vertical - tau;
      const first = arcs[0];
      if (!first) break;
      const banks: Slot[][] = [[], []];
      for (const a of arcs) {
        const mid = a.mid + rotation;
        const side = Math.cos(mid) >= 0 ? 1 : -1;
        banks[side > 0 ? 0 : 1].push({ ...a, start: a.start + rotation, mid, side, y: 0 });
      }
      if (Math.abs(banks[0].length - banks[1].length) > 1) continue;
      let score = 75 * (1 + Math.sin(first.mid + rotation));
      for (const bank of banks) {
        bank.sort((a, b) => Math.sin(a.mid) - Math.sin(b.mid));
        const spacing = Math.max(
          step,
          Math.min(radius * 0.92, (height - step) / Math.max(bank.length - 1, 1)),
        );
        bank.forEach((p, i) => {
          p.y = cy + (i - (bank.length - 1) / 2) * spacing;
          if (bank.length === 1) p.y += Math.min(radius, cy - step / 2) * Math.sin(p.mid);
          if (!p.index && i === 0 && arcs.length > 1) p.y = step / 2;
          const dy = (p.y - cy) / radius - Math.sin(p.mid);
          score += dy * dy;
          if (!p.index) score += i * 200 + (p.side < 0 ? 2 : 0);
        });
      }
      if (score < bestScore) {
        bestScore = score;
        best = banks.flat();
      }
    }

  // Direct segments are safe if they leave the circle outwards and meet the
  // vertical tangent in label order. Otherwise use one elbow on that tangent.
  const parts = [-1, 1]
    .flatMap((side) => {
      const bank = best
        .filter((p) => p.side === side)
        .map((p) => {
          const x = radius * Math.abs(Math.cos(p.mid));
          const y = radius * Math.sin(p.mid);
          const dy = p.y - cy - y;
          const atTangent = y + (dy * (radius - x)) / (dot - x);
          return { p, x, y, dy, atTangent };
        });

      // A common interpolation preserves order. Limit it by each sector's
      // tangent so the first leg never enters the filled ring.
      let fraction = 0.45;
      for (const { x, y, dy } of bank) {
        if (y * dy < 0) fraction = Math.min(fraction, (x * (radius - x)) / (-y * dy));
      }
      const bends = bank.map(({ y, dy }) => y + fraction * dy);
      return bank.map(({ p, x, y, dy, atTangent }, i) => {
        const direct =
          x * (dot - x) + y * dy >= 0 &&
          atTangent > (bends[i - 1] ?? -Infinity) &&
          atTangent < (bends[i + 1] ?? Infinity);
        if (direct) bends[i] = atTangent;
        const points = [[width / 2 + side * x, cy + y]];
        if (!direct) points.push([width / 2 + side * radius, cy + bends[i]]);
        points.push([width / 2 + side * dot, p.y]);
        return { ...p, points };
      });
    })
    .sort((a, b) => a.index - b.index);
  return { parts, radius, height, dot, compact, total, step, candidates: turns.length * 2 };
}
