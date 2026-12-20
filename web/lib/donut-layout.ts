const tau = 2 * Math.PI;
const vertical = Math.PI / 2;

type Arc = { index: number; angle: number; start: number; mid: number };
type Slot = Arc & { side: number; y: number; end: number };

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
  const ry = Math.max(radius + lead * 0.7, cy + 4);
  for (const turn of turns) {
    // Of two symmetric turns, prefer the largest category on the right.
    const rotation = turn + (Math.cos(turn + arcs[0]?.mid) < 0 ? Math.PI : 0);
    const right: Arc[] = [],
      left: Arc[] = [];
    for (const a of arcs) (Math.cos(a.mid + rotation) >= 0 ? right : left).push(a);
    if (Math.abs(right.length - left.length) > 1) continue;
    const slots: Slot[] = [];
    let score = 0;
    for (const bank of [right, left]) {
      const side = bank === right ? 1 : -1;
      const latitude = (a: Arc) => Math.asin(Math.sin(a.mid + rotation));
      bank.sort((a, b) => latitude(a) - latitude(b));
      const spacing = Math.max(step, Math.min(radius * 0.92, (height - step) / Math.max(bank.length - 1, 1)));
      bank.forEach((a, i) => {
        const y = (i - (bank.length - 1) / 2) * spacing;
        const end = Math.asin(y / ry);
        const mid = a.mid + rotation;
        const bend = latitude(a) - end;
        score += bend * bend + 0.15 * Math.abs(Math.sin(mid)) + (a.index === 0 && y > 0 ? 0.25 : 0);
        slots.push({ ...a, start: a.start + rotation, mid, side, y: cy + y, end });
      });
    }
    if (score < bestScore) {
      bestScore = score;
      best = slots;
    }
  }
  // At each concentric ellipse the leaders keep the same vertical order.
  // Interpolating angles instead of drawing chords keeps them outside the ring.
  const parts = best
    .sort((a, b) => a.index - b.index)
    .map((p) => {
      const from = Math.asin(Math.sin(p.mid));
      const points = Array.from({ length: 25 }, (_, i) => {
        const t = i / 24;
        const angle = from + (p.end - from) * t;
        return [
          width / 2 + p.side * (radius + lead * 0.83 * t) * Math.cos(angle),
          cy + (radius + (ry - radius) * t) * Math.sin(angle),
        ];
      });
      points.push([width / 2 + p.side * dot, p.y]);
      return { ...p, points };
    });
  return { parts, radius, height, dot, compact, total, step, candidates: turns.length * 2 };
}
