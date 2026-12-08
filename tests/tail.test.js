import test from 'node:test';
import assert from 'node:assert/strict';
import { tailPose, TAIL_LENGTH, TAIL_SEGMENTS } from '../src/tail.js';
import { spinePose } from '../src/gait.js';

const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const pitch = (a, b) => Math.atan2(b.y - a.y, a.x - b.x);
test('tail attaches behind the sacrum and preserves its arc length through the stride', () => {
  for (let i = 0; i < 240; i += 1) {
    const phase = i / 240;
    const rear = spinePose(phase)[0];
    const t = tailPose(phase);
    const root = t.points[0];
    assert.ok(root.x < rear.x && distance(root, rear) < 0.17);
    let length = 0;
    for (let j = 1; j < t.points.length; j += 1) length += distance(t.points[j], t.points[j - 1]);
    assert.ok(Math.abs(length - TAIL_LENGTH) < 1e-9);
    assert.ok(t.points.every((p) => p.y > 0.52));
  }
});
test('tail has a full shaft, a short round cap and backward-travelling curvature', () => {
  const { radii } = tailPose(0);
  assert.ok(radii[Math.floor(0.9 * TAIL_SEGMENTS)][0] / radii[2][0] > 0.76);
  assert.ok(radii.at(-2)[0] > 0.04);
  assert.deepEqual(radii.at(-1), [0, 0]);
  let curls = 0;
  let low = Infinity;
  let high = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < 240; i += 1) {
    const p = tailPose(i / 240).points;
    const base = pitch(p[0], p[2]);
    const end = pitch(p.at(-3), p.at(-1));
    if (base > 0.2 && end < -0.08) curls += 1;
    const h = p.at(-1).y - p[0].y;
    low = Math.min(low, h);
    high = Math.max(high, h);
    minZ = Math.min(minZ, p.at(-1).z);
    maxZ = Math.max(maxZ, p.at(-1).z);
    for (let j = 1; j < p.length - 1; j += 1) {
      assert.ok(Math.abs(pitch(p[j - 1], p[j]) - pitch(p[j], p[j + 1])) < 0.08);
    }
  }
  assert.ok(curls > 10);
  assert.ok(high - low > 0.16 && high - low < 0.45);
  assert.ok(maxZ - minZ < 0.06);
});
test('tail loops continuously in position and velocity, independent of playback history', () => {
  const e = 1e-5;
  const a = tailPose(-e).points;
  const b = tailPose(0).points;
  const c = tailPose(e).points;
  tailPose(0.57);
  const end = tailPose(1).points;
  b.forEach((p, i) => {
    assert.ok(distance(p, end[i]) < 1e-9);
    ['x', 'y', 'z'].forEach((axis) => {
      assert.ok(Math.abs((c[i][axis] + a[i][axis] - 2 * p[axis]) / e) < 0.002);
    });
  });
});
