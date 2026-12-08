import * as THREE from 'three';
import refineSurface from './refine-surface.js';
import { materials } from './wire-geometry.js';
import { TAIL_ROOT } from './tail.js';
import {
  headLoops, loopRay, faceRay, castHead, earShell, earHeights,
} from './head-shape.js';

const TAU = Math.PI * 2;
const N = 16;
// Head size relative to the proportions drawn in head-shape.js.
export const HEAD_SCALE = 1.134;
const mix = THREE.MathUtils.lerp;
const between = (a, b, t) => ({ x: mix(a.x, b.x, t), y: mix(a.y, b.y, t), z: mix(a.z, b.z, t) });
const ease = (t) => {
  const u = Math.max(0, Math.min(1, t));
  return u * u * (3 - 2 * u);
};

// Cross sections stay attached to fixed anatomical landmarks. Tail, trunk,
// skull and paws form one closed surface. A limb replaces faces in the flank:
// its first row uses the actual rim indices, not a tube buried in another tube.
const thorax = [
  // fractional vertebra, x offset, y offset, height radius, width radius
  // The croup narrows into the tail root instead of ending in a round cap.
  [0, TAIL_ROOT.x, TAIL_ROOT.y, 0.08, 0.076],
  [0, -0.128, 0.002, 0.124, 0.108],
  [0, -0.082, -0.03, 0.178, 0.146],
  // The belly hangs nearly level from the chest back to the groin, with only
  // a slight tuck-up: the thighs are mostly inside the body's outline.
  [0, -0.012, -0.055, 0.22, 0.178],
  [0.38, 0, -0.072, 0.25, 0.194],
  [0.88, 0, -0.09, 0.264, 0.198],
  [1.41, 0, -0.1, 0.262, 0.194],
  [1.96, 0, -0.104, 0.254, 0.188],
  [2.51, 0, -0.104, 0.244, 0.182],
  [3.08, 0, -0.103, 0.241, 0.18],
  [3.65, 0, -0.101, 0.247, 0.184],
  [4.23, 0, -0.099, 0.255, 0.192],
  [4.79, 0, -0.104, 0.274, 0.198],
  [5.28, 0, -0.108, 0.286, 0.202],
  [5.78, 0, -0.106, 0.286, 0.202],
  [6.22, 0, -0.096, 0.266, 0.196],
  [6.65, 0, -0.078, 0.228, 0.184],
  [7.04, 0, -0.054, 0.184, 0.164],
  [7.36, 0, -0.027, 0.147, 0.145],
];
// Limb cross-sections from the shoulder or hip down to the toes: which bone
// the loop sits on and how far along it, then its radius in front of the
// bone, behind it, and to either side. Muscle and tendon lie mostly behind
// the bone (triceps and elbow point, calf, heel), so the two differ.
const UPPER = 0;
const JOINT = 1;
const LOWER = 2;
const ANKLE = 3;
const DISTAL = 4;
const TOES = 5;
const foreLimb = [
  [UPPER, 0.34, 0.11, 0.135, 0.086],
  [UPPER, 0.58, 0.098, 0.122, 0.08],
  [UPPER, 0.82, 0.08, 0.1, 0.07],
  [JOINT, 0, 0.068, 0.09, 0.064],
  [LOWER, 0.16, 0.07, 0.078, 0.062],
  [LOWER, 0.4, 0.065, 0.066, 0.058],
  [LOWER, 0.66, 0.058, 0.058, 0.053],
  [LOWER, 0.88, 0.052, 0.053, 0.05],
  [ANKLE, 0, 0.049, 0.058, 0.052],
  [DISTAL, 0.35, 0.045, 0.05, 0.055],
  [DISTAL, 0.78, 0.044, 0.054, 0.062],
  // Paw: arched over the knuckles, flat on its pads, longer than it is tall.
  [TOES, 0, 0.043, 0.053, 0.068],
  [TOES, 0.5, 0.038, 0.055, 0.074],
  [TOES, 1.0, 0.029, 0.049, 0.066],
  [TOES, 1.35, 0.017, 0.031, 0.045],
];
// The thigh is a flat slab against the pelvis: its last number is the
// width on the inner side, the one before it the width on the outer side.
// The hamstrings run from the seat bones to below the knee, so the back of
// the thigh stays broad almost down to the knee instead of tapering early.
const hindLimb = [
  [UPPER, 0.34, 0.14, 0.176, 0.076, 0.11],
  [UPPER, 0.58, 0.142, 0.176, 0.074, 0.1],
  [UPPER, 0.82, 0.122, 0.152, 0.072, 0.084],
  [JOINT, 0, 0.086, 0.112, 0.066, 0.068],
  [LOWER, 0.16, 0.068, 0.108, 0.064],
  [LOWER, 0.4, 0.058, 0.088, 0.057],
  [LOWER, 0.66, 0.049, 0.064, 0.05],
  [LOWER, 0.88, 0.044, 0.054, 0.046],
  [ANKLE, 0, 0.043, 0.068, 0.047],
  [DISTAL, 0.35, 0.041, 0.048, 0.049],
  [DISTAL, 0.78, 0.041, 0.051, 0.056],
  [TOES, 0, 0.041, 0.052, 0.062],
  [TOES, 0.5, 0.036, 0.055, 0.068],
  [TOES, 1.0, 0.027, 0.049, 0.06],
  [TOES, 1.35, 0.016, 0.031, 0.041],
];
export function createSurface(parent) {
  const slots = [];
  const cageFaces = [];
  const rings = [];
  const sockets = [];
  const slot = () => {
    slots.push(0, 0, 0);
    return slots.length / 3 - 1;
  };
  const ring = (n) => Array.from({ length: n }, slot);
  const tri = (a, b, c) => cageFaces.push(a, b, c);
  function tile(a, b, c, d, flip) {
    if (flip) {
      tri(a, c, d);
      tri(a, d, b);
    } else {
      tri(a, c, b);
      tri(b, c, d);
    }
  }
  function bridge(a, b, k = 0) {
    for (let j = 0; j < a.length; j += 1) {
      const h = (j + 1) % a.length;
      tile(a[j], a[h], b[j], b[h], k % 2);
    }
  }
  // Stitch a larger attachment loop into a lighter distal mesh without caps.
  function transition(a, b) {
    let i = 0;
    let j = 0;
    while (i < a.length || j < b.length) {
      const u = (i + 1) / a.length;
      const w = (j + 1) / b.length;
      const v = a[i % a.length];
      const q = b[j % b.length];
      if (Math.abs(u - w) < 1e-9) {
        tile(v, a[(i + 1) % a.length], q, b[(j + 1) % b.length], i % 2);
        i += 1;
        j += 1;
      } else if (u < w) {
        tri(v, q, a[(i + 1) % a.length]);
        i += 1;
      } else {
        tri(v, q, b[(j + 1) % b.length]);
        j += 1;
      }
    }
  }
  const tailTip = slot();
  const tailRows = [];
  const samples = [31, 30, 28, 26, 24, 22, 20, 18, 16, 14, 12, 10, 8, 6, 4, 2, 1];
  samples.forEach(() => {
    const row = ring(8);
    tailRows.push(row);
    if (tailRows.length === 1) {
      for (let j = 0; j < 8; j += 1) tri(tailTip, row[j], row[(j + 1) % 8]);
    } else bridge(tailRows.at(-2), row, tailRows.length);
  });
  for (let i = 0; i < thorax.length + headLoops.length; i += 1) rings.push(ring(N));
  const last = tailRows.at(-1);
  const root = rings[0];
  for (let j = 0; j < 8; j += 1) {
    const a = last[j];
    const b = last[(j + 1) % 8];
    const c = root[j * 2];
    const d = root[j * 2 + 1];
    const e = root[(j * 2 + 2) % N];
    tri(a, c, d);
    tri(a, d, b);
    tri(b, d, e);
  }
  const neckCount = thorax.length;
  [-1, 1].forEach((side) => {
    // The hind opening runs well forward along the flank, so the skin between
    // it and the thigh spans the fold from belly to knee.
    sockets.push({
      kind: 'leg',
      front: false,
      side,
      lo: 1,
      hi: 8,
      min: 1,
      max: 7,
    });
    sockets.push({
      kind: 'leg',
      front: true,
      side,
      lo: 12,
      hi: 17,
      min: 2,
      max: 7,
    });
    sockets.push({
      kind: 'ear',
      side,
      lo: neckCount + 1,
      hi: neckCount + 4,
      min: 1,
      max: 4,
    });
  });
  const blocked = (i, j) => sockets.some(
    (s) => i >= s.lo
        && i < s.hi
        && (s.side === 1 ? j : N - 1 - j) >= s.min
        && (s.side === 1 ? j : N - 1 - j) < s.max,
  );
  for (let i = 0; i < rings.length - 1; i += 1) {
    for (let j = 0; j < N; j += 1) {
      if (!blocked(i, j)) {
        const h = (j + 1) % N;
        tile(rings[i][j], rings[i][h], rings[i + 1][j], rings[i + 1][h], i % 2);
      }
    }
  }
  // A triangulated facial sheet spans both cheeks. Its boundary stitches to
  // the cranium, while interior rows cross the nose instead of ending there.
  const faceGrid = Array.from({ length: 9 }, () => ring(9));
  const faceBoundary = [];
  for (let column = 4; column < 8; column += 1) faceBoundary.push(faceGrid[0][column]);
  for (let row = 0; row < 8; row += 1) faceBoundary.push(faceGrid[row][8]);
  for (let column = 8; column > 0; column -= 1) faceBoundary.push(faceGrid[8][column]);
  for (let row = 8; row > 0; row -= 1) faceBoundary.push(faceGrid[row][0]);
  for (let column = 0; column < 4; column += 1) faceBoundary.push(faceGrid[0][column]);
  transition(rings.at(-1), faceBoundary);
  for (let row = 0; row < 8; row += 1) {
    for (let column = 0; column < 8; column += 1) {
      tile(
        faceGrid[row][column],
        faceGrid[row][column + 1],
        faceGrid[row + 1][column],
        faceGrid[row + 1][column + 1],
        row % 2,
      );
    }
  }
  // Sockets are built in this function; this pass fills in their rims, cuffs and rows.
  /* eslint-disable no-param-reassign */
  sockets.forEach((s) => {
    s.rim = [];
    s.uv = [];
    const push = (x, a) => {
      s.rim.push(rings[x][(N + a * s.side) % N]);
      const u = (2 * (x - s.lo)) / (s.hi - s.lo) - 1;
      const v = 1 - (2 * (a - s.min)) / (s.max - s.min);
      const r = Math.hypot(u, v);
      s.uv.push([u / r, v / r]);
    };
    for (let i = s.lo; i < s.hi; i += 1) push(i, s.min);
    for (let j = s.min; j < s.max; j += 1) push(s.hi, j);
    for (let i = s.hi; i > s.lo; i -= 1) push(i, s.max);
    for (let j = s.max; j > s.min; j -= 1) push(s.lo, j);
    if (s.kind === 'leg') {
      s.cuff = [ring(s.rim.length), ring(s.rim.length)];
      bridge(s.rim, s.cuff[0]);
      bridge(s.cuff[0], s.cuff[1], 1);
      s.distalUV = Array.from({ length: 12 }, (_, j) => {
        const at = (j * s.uv.length) / 12;
        const k = Math.floor(at);
        const f = at - k;
        const a = s.uv[k];
        const b = s.uv[(k + 1) % s.uv.length];
        const u = mix(a[0], b[0], f);
        const v = mix(a[1], b[1], f);
        const l = Math.hypot(u, v);
        return [u / l, v / l];
      });
    }
    const rows = s.kind === 'ear' ? earHeights.length : foreLimb.length;
    s.rows = [];
    let before = s.cuff?.[1] || s.rim;
    for (let i = 0; i < rows; i += 1) {
      const row = ring(s.distalUV?.length || before.length);
      s.rows.push(row);
      if (before.length === row.length) bridge(before, row, i);
      else transition(before, row);
      before = row;
    }
    s.end = slot();
    for (let j = 0; j < before.length; j += 1) {
      tri(before[j], before[(j + 1) % before.length], s.end);
    }
  });
  const cage = new Float32Array(slots.length);
  const count = slots.length / 3;
  const band = new Uint16Array(count);
  const smoothing = new Float32Array(count).fill(0.93);
  let bandId = 0;
  function tag(row, smooth, thin = false) {
    if (thin) bandId += 1;
    row.forEach((id) => {
      smoothing[id] = smooth;
      if (thin) band[id] = bandId;
    });
  }
  tailRows.forEach((r) => tag(r, 0.55, true));
  sockets.forEach((s) => {
    if (s.kind === 'ear') {
      s.rows.forEach((row) => tag(row, 0.5));
      return;
    }
    s.rows.forEach((row, i) => {
      let weight = 0.55;
      if (i >= 10) weight = 0;
      else if (i < 5) weight = 1;
      tag(row, weight, i >= 5);
    });
  });
  /* eslint-enable no-param-reassign */
  faceGrid.forEach((row) => tag(row, 0.65));
  const refined = refineSurface(cageFaces, count, band, smoothing, new Set(rings[neckCount]));
  const { faces } = refined;
  // The head is rigid, so its skin is shaped once in the head frame and only
  // moved afterwards. Skull and face vertices are cast onto the head solid:
  // first the cage, then every refined vertex that depends on them alone.
  const headRings = rings.slice(neckCount);
  const ears = sockets.filter((s) => s.kind === 'ear');
  const skullIds = [...headRings.flat(), ...faceGrid.flat()];
  const headIds = [...skullIds, ...ears.flatMap((s) => [...s.rows.flat(), s.end])];
  const local = new Float32Array(slots.length);
  const rays = new Float32Array(slots.length);
  const aims = new Float32Array(slots.length);
  const hit = [0, 0, 0];
  const aim = (id, ray) => {
    rays.set(ray.slice(0, 3), id * 3);
    aims.set(ray.slice(3), id * 3);
    local.set(castHead(...ray, hit), id * 3);
  };
  headRings.forEach((row, i) => row.forEach((id, j) => aim(id, loopRay(i, j, N))));
  faceGrid.forEach((row, r) => row.forEach((id, c) => aim(id, faceRay(1 - r / 4, c / 4 - 1))));
  ears.forEach((s) => {
    const shell = earShell(
      s.rim.map((id) => [...local.subarray(id * 3, id * 3 + 3)]),
      s.side,
    );
    shell.rows.forEach((row, i) => row.forEach((p, j) => local.set(p, s.rows[i][j] * 3)));
    local.set(shell.tip, s.end * 3);
  });
  const size = refined.count * 3;
  const headSkin = new Float32Array(size);
  refined.evaluate(local, headSkin);
  // A refined vertex belongs to a set when all of its weight comes from it.
  const within = (ids) => {
    const mark = new Float32Array(slots.length);
    const share = new Float32Array(size);
    ids.forEach((id) => {
      mark[id * 3] = 1;
    });
    refined.evaluate(mark, share);
    return Array.from({ length: refined.count }, (_, i) => i).filter(
      (i) => share[i * 3] > 1 - 1e-5,
    );
  };
  const origin = new Float32Array(size);
  const heading = new Float32Array(size);
  refined.evaluate(rays, origin);
  refined.evaluate(aims, heading);
  within(skullIds).forEach((i) => {
    const k = i * 3;
    headSkin.set(
      castHead(
        origin[k],
        origin[k + 1],
        origin[k + 2],
        heading[k],
        heading[k + 1],
        heading[k + 2],
        hit,
      ),
      k,
    );
  });
  const rigid = Uint32Array.from(within(headIds), (i) => i * 3);
  for (let i = 0; i < local.length; i += 1) local[i] *= HEAD_SCALE;
  for (let i = 0; i < size; i += 1) headSkin[i] *= HEAD_SCALE;
  // Orient the complete shell consistently, including mirrored branch loops.
  const adjacency = new Map();
  const neighbors = Array.from({ length: faces.length / 3 }, () => []);
  for (let f = 0; f < neighbors.length; f += 1) {
    for (let i = 0; i < 3; i += 1) {
      const a = faces[f * 3 + i];
      const b = faces[f * 3 + ((i + 1) % 3)];
      const id = `${Math.min(a, b)}:${Math.max(a, b)}`;
      const e = adjacency.get(id);
      if (e) {
        neighbors[e.f].push([f, e.a === a]);
        neighbors[f].push([e.f, e.a === a]);
        e.g = f;
      } else adjacency.set(id, { a, b, f });
    }
  }
  const sign = new Int8Array(neighbors.length);
  sign[0] = 1;
  const stack = [0];
  while (stack.length) {
    const f = stack.pop();
    neighbors[f].forEach(([g, flip]) => {
      if (!sign[g]) {
        sign[g] = flip ? -sign[f] : sign[f];
        stack.push(g);
      }
    });
  }
  for (let i = 0; i < sign.length; i += 1) {
    if (sign[i] < 0) [faces[3 * i], faces[3 * i + 1]] = [faces[3 * i + 1], faces[3 * i]];
  }
  const entries = [...adjacency.values()];
  const edges = entries.flatMap((e) => [e.a, e.b]);
  const positions = new Float32Array(refined.count * 3);
  const attr = new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage);
  function geom(indices) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', attr);
    g.setIndex(indices);
    return g;
  }
  const depth = new THREE.Mesh(geom(faces), materials.depth);
  depth.name = 'continuous-feline-skin';
  depth.renderOrder = -10;
  depth.userData.skullVertices = headIds;
  depth.userData.faceVertices = faceGrid.flat();
  depth.userData.skullRingVertices = headRings.flat();
  depth.userData.earVertices = ears.flatMap((s) => [...s.rows.flat(), s.end]);
  const wire = new THREE.LineSegments(geom(edges), materials.grid);
  const contourGeom = geom(
    new THREE.BufferAttribute(new Uint16Array(edges.length), 1).setUsage(THREE.DynamicDrawUsage),
  );
  const contour = new THREE.LineSegments(contourGeom, materials.ink);
  const facing = new Uint8Array(faces.length / 3);
  const eye = new THREE.Vector3();
  // Update the silhouette before WebGL uploads the index buffer, so fast paws
  // and their outline belong to the same frame.
  const lastEye = new THREE.Vector3(Infinity, Infinity, Infinity);
  let lastVersion = -1;
  const updateContour = (camera) => {
    camera.getWorldPosition(eye);
    depth.worldToLocal(eye);
    if (lastVersion === attr.version && lastEye.distanceToSquared(eye) < 1e-14) return;
    lastVersion = attr.version;
    lastEye.copy(eye);
    for (let i = 0; i < facing.length; i += 1) {
      const a = faces[i * 3] * 3;
      const b = faces[i * 3 + 1] * 3;
      const c = faces[i * 3 + 2] * 3;
      const x = positions[a];
      const y = positions[a + 1];
      const z = positions[a + 2];
      const ux = positions[b] - x;
      const uy = positions[b + 1] - y;
      const uz = positions[b + 2] - z;
      const vx = positions[c] - x;
      const vy = positions[c + 1] - y;
      const vz = positions[c + 2] - z;
      facing[i] = (uy * vz - uz * vy) * (eye.x - x)
          + (uz * vx - ux * vz) * (eye.y - y)
          + (ux * vy - uy * vx) * (eye.z - z)
        > 0;
    }
    let n = 0;
    const dst = contourGeom.index;
    entries.forEach((e) => {
      if (facing[e.f] !== facing[e.g]) {
        dst.array[n] = e.a;
        dst.array[n + 1] = e.b;
        n += 2;
      }
    });
    dst.needsUpdate = true;
    contourGeom.setDrawRange(0, n);
  };
  depth.frustumCulled = false;
  wire.frustumCulled = false;
  contour.frustumCulled = false;
  parent.add(depth, wire, contour);
  const put = (id, x, y, z) => {
    const k = id * 3;
    cage[k] = x;
    cage[k + 1] = y;
    cage[k + 2] = z;
  };
  function update(spine, cranial, tail, legs, sway) {
    const h = cranial.head;
    const cp = Math.cos(cranial.pitch);
    const sp = Math.sin(cranial.pitch);
    const headPoint = (id, x, y, z) => put(id, h.x + x * cp - y * sp, h.y + x * sp + y * cp, z);
    const tailEnd = tail.points.at(-1);
    put(tailTip, tailEnd.x, tailEnd.y, tailEnd.z);
    samples.forEach((s, i) => {
      const a = tail.points[s + 1];
      const b = tail.points[s - 1];
      const c = tail.points[s];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      const nx = (a.y - b.y) / len;
      const ny = (b.x - a.x) / len;
      tailRows[i].forEach((id, j) => {
        const u = Math.cos((j * TAU) / 8) * tail.radii[s][0];
        const v = Math.sin((j * TAU) / 8) * tail.radii[s][1];
        put(id, c.x + nx * u, c.y + ny * u, c.z + v);
      });
    });
    // Keep volume under the ribcage as the loin rounds; otherwise the belly
    // mirrors the crest exactly and reads as the underside of a bent pipe.
    const bend = Math.max(
      0,
      Math.atan2(spine[1].y - spine[0].y, spine[1].x - spine[0].x)
        - Math.atan2(spine[7].y - spine[6].y, spine[7].x - spine[6].x)
        - 0.18,
    );
    // Each trunk loop rolls about the spine with its end of the body: the
    // hindquarters with the pelvis, the ribcage with the shoulders, easing to
    // level at the neck so the head is not carried along.
    const rollAt = (t) => sway.hindRoll * (1 - ease((t - 0.8) / 3.4))
      + sway.foreRoll * ease((t - 3.2) / 2.4) * (1 - ease((t - 6.9) / 0.7));
    // A loaded foreleg pushes its shoulder blade up through the back.
    const bladeAt = (t, angle) => {
      const around = Math.acos(Math.cos(angle));
      const load = sway.foreLoad[Math.sin(angle) < 0 ? -1 : 1];
      return 0.036 * load * Math.exp(-(((t - 6.15) / 0.8) ** 2) - ((around - 0.6) / 0.42) ** 2);
    };
    // frame: x, spine y, spine z, loop centre y, height radius, width radius, roll, t
    const skin = (f, angle) => {
      const lift = bladeAt(f[7], angle);
      const y = f[3] - f[1] + (f[4] + lift) * Math.cos(angle);
      const z = (f[5] + lift) * Math.sin(angle);
      const cos = Math.cos(f[6]);
      const sin = Math.sin(f[6]);
      return [f[0], f[1] + y * cos - z * sin, f[2] + y * sin + z * cos];
    };
    const trunkFrames = thorax.map(([t, dx, dy, r, w], i) => {
      const k = Math.floor(t);
      const c = between(spine[k], spine[k + 1], t - k);
      const belly = 0.048 * bend * bend * Math.exp(-((t - 3.4) ** 2) / 4);
      const crest = 0.022 * bend * bend * Math.exp(-((t - 2.35) ** 2) / 2.8);
      const frame = [
        c.x + dx,
        c.y,
        c.z,
        c.y + dy - belly + crest / 2,
        r + belly + crest / 2,
        w,
        rollAt(t),
        t,
      ];
      rings[i].forEach((id, j) => put(id, ...skin(frame, (j * TAU) / N)));
      return frame;
    });
    headIds.forEach((id) => {
      const k = id * 3;
      headPoint(id, local[k], local[k + 1], local[k + 2]);
    });
    sockets.forEach((s) => {
      if (s.kind === 'ear') return;
      const leg = legs.find((l) => l.front === s.front && l.side === s.side);
      const {
        base, joint, ankle, toe, tip, toeAngle,
      } = leg;
      // Round the shared opening on the flank; its updated vertices are also
      // used by adjacent belly and back faces, so there is never a seam.
      for (let j = 0; j < s.rim.length; j += 1) {
        const [u, v] = s.uv[j];
        const x = mix(s.lo, s.hi, (u + 1) / 2);
        const k = Math.min(s.hi - 1, Math.floor(x));
        const a = trunkFrames[k];
        const b = trunkFrames[k + 1];
        const f = x - k;
        const angle = (mix(s.min, s.max, (1 - v) / 2) * TAU) / N;
        put(
          s.rim[j],
          ...skin(
            a.map((value, n) => mix(value, b[n], f)),
            s.side * angle,
          ),
        );
      }
      const rounded = (a, b, c, ta, tb) => {
        const corner = between(between(b, a, ta), between(b, c, tb), 0.5);
        return between(b, corner, 0.56);
      };
      const profile = s.front ? foreLimb : hindLimb;
      // Hide near the hip follows the thigh bone only part of the way: the
      // root of the thigh stays with the pelvis while the knee swings, so the
      // flank drapes onto the thigh without folding back on itself.
      const hang = Math.atan2(base.y - leg.pivot.y, base.x - leg.pivot.x);
      const swing = Math.atan2(joint.y - base.y, joint.x - base.x) - hang;
      const femur = Math.hypot(joint.x - base.x, joint.y - base.y);
      const thigh = (t) => {
        const follow = s.front ? 1 : Math.min(1, 0.42 + 0.72 * t);
        const angle = hang + follow * Math.atan2(Math.sin(swing), Math.cos(swing));
        return {
          x: base.x + Math.cos(angle) * femur * t,
          y: base.y + Math.sin(angle) * femur * t,
          z: mix(base.z, joint.z, t),
        };
      };
      const centerOf = (part, t) => {
        if (part === UPPER) return thigh(t);
        if (part === JOINT) return rounded(base, joint, ankle, 0.2, 0.18);
        if (part === LOWER) return between(joint, ankle, t);
        if (part === ANKLE) return rounded(joint, ankle, toe, 0.18, 0.28);
        if (part === DISTAL) return between(ankle, toe, t);
        return between(toe, tip, t);
      };
      const centers = profile.map(([part, t]) => centerOf(part, t));
      const up = centers[0];
      let upperAngle = 0;
      for (let i = 0; i < centers.length; i += 1) {
        const before = i ? centers[i - 1] : base;
        const after = centers[i + 1] || tip;
        const c = centers[i];
        // Bisect unit bone directions, so an unequal-length pair cannot pull
        // the joint's ring back through one of the two bones in a deep fold.
        const a = Math.atan2(c.y - before.y, c.x - before.x);
        const b = Math.atan2(after.y - c.y, after.x - c.x);
        const ang = profile[i][0] === TOES
          ? toeAngle
          : a + 0.5 * Math.atan2(Math.sin(b - a), Math.cos(b - a));
        if (i === 0) upperAngle = ang;
        const [, , front, back, outer, inner = outer] = profile[i];
        const sin = Math.sin(ang);
        const cos = Math.cos(ang);
        for (let j = 0; j < s.distalUV.length; j += 1) {
          const [u, v] = s.distalUV[j];
          const r = (u > 0 ? front : back) * u;
          put(
            s.rows[i][j],
            c.x - sin * r,
            c.y + cos * r,
            c.z + s.side * v * (v > 0 ? outer : inner),
          );
        }
      }
      for (let j = 0; j < s.rim.length; j += 1) {
        const [u, v] = s.uv[j];
        const k = s.rim[j] * 3;
        const r = (u > 0 ? profile[0][2] : profile[0][3]) * u;
        const x = up.x - Math.sin(upperAngle) * r;
        const y = up.y + Math.cos(upperAngle) * r;
        const z = up.z + s.side * v * (v > 0 ? profile[0][4] : (profile[0][5] ?? profile[0][4]));
        for (let i = 0; i < 2; i += 1) {
          const t = (i + 1) / 3;
          const bulge = Math.sin(t * Math.PI);
          put(
            s.cuff[i][j],
            mix(cage[k], x, t) + (0.028 * u - ((s.front ? 0 : 0.03) * (1 - u)) / 2) * bulge,
            mix(cage[k + 1], y, t) + 0.025 * Math.max(0, v) * bulge,
            mix(cage[k + 2], z, t) + s.side * (0.012 + 0.016 * v) * bulge,
          );
        }
      }
      // Toe tips close just under the paw's centre line, as a blunt rounded end.
      put(
        s.end,
        tip.x + 0.043 * Math.cos(toeAngle) + 0.012 * Math.sin(toeAngle),
        tip.y + 0.043 * Math.sin(toeAngle) - 0.012 * Math.cos(toeAngle),
        tip.z,
      );
    });
    refined.evaluate(cage, positions);
    rigid.forEach((k) => {
      const x = headSkin[k];
      const y = headSkin[k + 1];
      positions[k] = h.x + x * cp - y * sp;
      positions[k + 1] = h.y + x * sp + y * cp;
      positions[k + 2] = headSkin[k + 2];
    });
    attr.needsUpdate = true;
  }
  return { update, updateContour };
}
