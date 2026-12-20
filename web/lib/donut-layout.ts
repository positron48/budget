const tau = 2 * Math.PI;
const vertical = Math.PI / 2;

type Arc = { index: number; angle: number; start: number; mid: number };
type Slot = Arc & { side: number; y: number; anchor: number };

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
  // Prefer a top anchor in the largest slice. If the vertical axis
  // passes through it, either side can take that label. Keep midpoints
  // as a fallback for distributions with many tiny slices.
  for (const turn of turns)
    for (const half of [0, Math.PI]) {
      const rotation = ((turn + half + vertical) % tau) - vertical - tau;
      const first = arcs[0];
      if (!first) break;
      const inset = Math.min(0.025, first.angle / 4);
      const end = rotation + first.angle;
      const inside = (angle: number) => Math.min(end - inset, Math.max(rotation + inset, angle));
      const banks: Slot[][] = [[], []];
      for (const a of arcs.slice(1)) {
        const mid = a.mid + rotation;
        const side = Math.cos(mid) >= 0 ? 1 : -1;
        banks[side > 0 ? 0 : 1].push({ ...a, start: a.start + rotation, mid, anchor: mid, side, y: 0 });
      }
      const anchor = [inside(-vertical + 0.43), inside(-vertical - 0.43), first.mid + rotation]
        .sort((a, b) => Math.sin(a) - Math.sin(b))
        .find((angle) =>
          Math.cos(angle) >= 0 ? banks[0].length <= banks[1].length : banks[1].length <= banks[0].length,
        );
      if (anchor === undefined || Math.abs(banks[0].length - banks[1].length) > 2) continue;
      const side = Math.cos(anchor) >= 0 ? 1 : -1;
      banks[side > 0 ? 0 : 1].push({
        ...first,
        start: rotation,
        mid: first.mid + rotation,
        anchor,
        side,
        y: 0,
      });
      let score = 35 * (1 + Math.sin(first.mid + rotation)) + 40 * (1 + Math.sin(anchor));
      for (const bank of banks) {
        bank.sort((a, b) => Math.sin(a.anchor) - Math.sin(b.anchor));
        const spacing = Math.max(
          step,
          Math.min(radius * 0.92, (height - step) / Math.max(bank.length - 1, 1)),
        );
        bank.forEach((p, i) => {
          p.y = cy + (i - (bank.length - 1) / 2) * spacing;
          if (bank.length === 1) p.y += Math.min(radius, cy - step / 2) * Math.sin(p.anchor);
          if (!p.index && i === 0 && arcs.length > 1) p.y = step / 2;
          const dy = (p.y - cy) / radius - Math.sin(p.anchor);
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
          const x = radius * Math.abs(Math.cos(p.anchor));
          const y = radius * Math.sin(p.anchor);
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
