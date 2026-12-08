import { spinePose, bodyPose } from './gait.js';
import { motionCurve } from './motion-curve.js';
// About six tenths of the head-and-body length, as on a short-haired cat.
export const TAIL_SEGMENTS = 32;
export const TAIL_LENGTH = 1.22;
// Tail root behind and just above the sacrum; the rump's last skin loop is
// centred on the same point.
export const TAIL_ROOT = { x: -0.165, y: 0.028 };

// Angles above the rearward horizontal. The root changes with the pelvic
// stroke; curvature and the far tip respond progressively later along the arc.
// The neutral shaft has a low arch; it does not wag side to side on a sine.
// In a straight gallop the tail works in the vertical plane. Its root moves
// with the pelvis, so the whole tail drifts a little from side to side, but
// it is not swung as a counterweight: that only happens in turns.
const direction = motionCurve(
  [
    [0, 0.21, 0.23],
    [0.16, 0.035, 0.13],
    [0.31, 0.035, -0.02],
    [0.49, 0.21, -0.21],
    [0.64, 0.43, -0.36],
    [0.78, 0.5, -0.26],
    [0.9, 0.39, 0.1],
    [1, 0.21, 0.23],
  ],
  { periodic: true },
);
const widths = Array.from({ length: TAIL_SEGMENTS + 1 }, (_, i) => {
  const t = i / TAIL_SEGMENTS;
  const u = Math.max(0, Math.min(1, (t - 0.42) / 0.5));
  // An even shaft that thins a little towards the tip, and a thick root
  // that carries the croup into the tail over its first few segments.
  const shaft = 0.052
    + 0.01 * Math.exp(-12 * t)
    + 0.022 * Math.exp(-t / 0.03)
    - 0.006 * u * u * (3 - 2 * u);
  const cap = t < 0.955 ? 1 : Math.sqrt(Math.max(0, 1 - ((t - 0.955) / 0.045) ** 2));
  return [shaft * cap, shaft * cap * 0.96];
});
// A tail driven by its own root/tip elevation curve and the pelvis pitch.
// Shared by every gait; each gait supplies its own `direction` keys.
export function makeTail(directionAt, pelvisPitchAt, spineAt) {
  return function sampleTail(phase, spine = spineAt(phase)) {
    const rear = spine[0];
    const points = [{ x: rear.x + TAIL_ROOT.x, y: rear.y + TAIL_ROOT.y, z: rear.z ?? 0 }];
    const step = TAIL_LENGTH / TAIL_SEGMENTS;
    for (let i = 0; i < TAIL_SEGMENTS; i += 1) {
      const s = (i + 0.5) / TAIL_SEGMENTS;
      const lag = 0.16 * s * s;
      const [root, tip] = directionAt(phase - lag);
      const bend = s * s * (3 - 2 * s);
      const elevation = root * (1 - bend)
        + tip * bend
        + 0.075 * Math.sin(Math.PI * s)
        - 0.1 * pelvisPitchAt(phase - lag) * (1 - s);
      const yaw = 0.025 + 0.043 * s * (root - tip);
      const p = points[i];
      const h = step * Math.cos(elevation);
      points.push({
        x: p.x - h * Math.cos(yaw),
        y: p.y + step * Math.sin(elevation),
        z: p.z + h * Math.sin(yaw),
      });
    }
    return { points, radii: widths };
  };
}
export const tailPose = makeTail(direction, (phase) => bodyPose(phase).pelvisPitch, spinePose);
