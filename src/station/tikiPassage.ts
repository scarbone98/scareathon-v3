import {
  AdditiveBlending,
  AlwaysDepth,
  BufferGeometry,
  CanvasTexture,
  CatmullRomCurve3,
  Color,
  CustomBlending,
  CylinderGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PlaneGeometry,
  Quaternion,
  RepeatWrapping,
  SRGBColorSpace,
  SrcAlphaFactor,
  Texture,
  Vector3,
  ZeroFactor,
  type Material,
} from "three";
import { PASSAGE_LIGHT } from "./tikiCover.ts";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

// The passage behind the carved tiki on the flyer stand's left cupboard, down to the Tiki Bar: in
// through the cupboard, out through the wall behind it, then lower and roomier than any cupboard,
// between split bamboo and woven mats under lashed bamboo ribs, round a bend to where the bar's light fills the far end.
// Everything's in the stand's own space (metres, from its foot; -z is into the wall).
//
// How it's behind a cupboard 40 cm deep with a wall at its back: nothing has a hole cut in it. The
// passage is drawn before the rest of the station, then the doorway itself is drawn, into the depth
// buffer only, so whatever's really behind the doorway (the cupboard's back, the wall) loses to it,
// and the stand and the wall round about, being nearer, cover the passage everywhere else. Once
// you're through the doorway only the passage is drawn (see PASSAGE_LAYER). So its parts are all
// drawn as solid things, the glows too: anything see-through is drawn too late for this.
//
// Its light is worked out once, into the corners' colours; no lamp here is a real one (a light more
// or less rebuilds every lit material in the station).

export const PASSAGE_LAYER = 1;
// The doorway: between the stand's rails and stiles
export const DOORWAY = { x: -0.35, y: 0.3575, z: 0.243, w: 0.64, h: 0.565 };

// Down the middle of its floor, and how wide and tall it is there: x, floor, z, width, height
const SECTIONS = [
  [-0.35, 0.068, 0.243, 0.66, 0.58],
  [-0.35, 0.068, -0.15, 0.65, 0.58],
  [-0.35, 0.03, -0.5, 0.7, 0.66],
  [-0.35, -0.22, -0.95, 1.1, 1.16],
  [-0.35, -0.5, -2, 1.25, 1.35],
  [-0.35, -0.78, -3.2, 1.3, 1.42],
  [-0.22, -0.95, -4.3, 1.35, 1.46],
  [0.25, -1, -5.1, 1.4, 1.5],
  [1.1, -1, -5.55, 1.4, 1.5],
  [2.25, -1, -5.6, 1.4, 1.5],
];
const LAST = SECTIONS.length - 1;
const FLOOR_LINE = new CatmullRomCurve3(SECTIONS.map(([x, y, z]) => new Vector3(x, y, z)), false, "centripetal");
const UP = new Vector3(0, 1, 0);

// A place along it (0 to LAST, a whole number at each section): the floor's middle there, which way
// is right, and its size
function sectionAt(at: number) {
  const i = Math.min(Math.floor(at), LAST - 1);
  const k = at - i;
  const s = k * k * (3 - 2 * k);
  const middle = FLOOR_LINE.getPoint(at / LAST);
  const ahead = FLOOR_LINE.getTangent(at / LAST).setY(0).normalize();
  const size = (n: 3 | 4) => SECTIONS[i][n] + (SECTIONS[i + 1][n] - SECTIONS[i][n]) * s;
  return { middle, ahead, right: ahead.clone().cross(UP), w: size(3), h: size(4) };
}

// The way your eyes go: from in front of the doorway, down it, round the bend and up to the light the
// far end is full of. (The last point's past the end: what's looked at is always some way on)
const EYES = new CatmullRomCurve3(
  [[-0.35, 0.37, 0.72], [-0.35, 0.36, 0.2], [-0.35, 0.33, -0.35], [-0.35, 0.29, -0.85], [-0.35, 0.18, -1.7], [-0.35, -0.02, -2.6], [-0.33, -0.17, -3.4], [-0.2, -0.24, -4.15], [0.2, -0.25, -4.9], [0.9, -0.25, -5.4], [1.75, -0.25, -5.57], [3.4, -0.25, -5.64]].map(([x, y, z]) => new Vector3(x, y, z)),
  false,
  "centripetal"
);
EYES.arcLengthDivisions = 600;
const LONG = EYES.getLength();
const AHEAD = 1.15 / LONG;
// (as near to the light as fills the widest screen with it)
const END_X = SECTIONS[LAST][0] - 0.42;
let end = 1;
while (EYES.getPointAt(end).x > END_X) end -= 0.002;
const passagePose = (k: number) => {
  const eye = EYES.getPointAt(k * end);
  const on = EYES.getPointAt(Math.min(k * end + AHEAD, 1)).sub(eye);
  return { x: eye.x, y: eye.y, z: eye.z, yaw: Math.atan2(-on.x, -on.z), pitch: Math.atan2(on.y, Math.hypot(on.x, on.z)) };
};
// The whole trip from wherever you stand, in one go: over to the doorway and, before that's done,
// on in, then steadily all the way (so there's no stopping at the door, nor at the end). `t`: seconds
export const TRIP = 3.1;
const SET_OFF = 0.4;
const PICKING_UP = 0.4;
type Pose = { x: number; y: number; z: number; yaw: number; pitch: number };
export function tripPose(from: Pose, t: number): Pose {
  const s = Math.min(1, t / 0.85);
  const over = s * s * (3 - 2 * s);
  const gone = Math.max(0, t - SET_OFF);
  const k = (gone < PICKING_UP ? (gone * gone) / (2 * PICKING_UP) : gone - PICKING_UP / 2) / (TRIP - SET_OFF - PICKING_UP / 2);
  const to = passagePose(Math.min(1, k));
  const turn = Math.atan2(Math.sin(to.yaw - from.yaw), Math.cos(to.yaw - from.yaw));
  const mix = (a: number, b: number) => a + (b - a) * over;
  return { x: mix(from.x, to.x), y: mix(from.y, to.y), z: mix(from.z, to.z), yaw: from.yaw + turn * over, pitch: mix(from.pitch, to.pitch) };
}

// The torches, on the ribs (which rib, which side), and the bar's own light, round the bend
const RIBS = [2.55, 3.05, 3.5, 3.95, 4.45, 4.95, 5.5, 6.1, 6.75, 7.4, 8.1, 8.95];
const TORCHES: [number, 1 | -1][] = [[2, -1], [5, 1]];
const WARM = [1, 0.6, 0.26];
type Glow = { at: Vector3; power: number; reach: number };

function lightOn(at: Vector3, normal: Vector3, glows: Glow[]) {
  let lit = 0;
  glows.forEach((glow) => {
    const to = glow.at.clone().sub(at);
    const far = to.length();
    const facing = 0.35 + 0.65 * Math.max(0, normal.dot(to) / Math.max(far, 0.001));
    lit += (glow.power * facing) / (1 + (far / glow.reach) ** 2);
  });
  lit = 2 * (1 - Math.exp(-lit / 2)); // (never so bright it goes yellow)
  return [0.1 + lit * WARM[0], 0.075 + lit * WARM[1], 0.06 + lit * WARM[2]];
}
// How far everything's lost in the light, on the way up to the far end: 0 not at all, 1 there's only light
const lost = (x: number) => Math.min(1, Math.max(0, 1 - (SECTIONS[LAST][0] - 0.05 - x) / 2.1)) ** 1.5;
function bakeLight(geometry: BufferGeometry, glows: Glow[]) {
  const position = geometry.attributes.position;
  const normal = geometry.attributes.normal;
  const colours: number[] = [];
  for (let i = 0; i < position.count; i += 1)
    colours.push(...lightOn(new Vector3().fromBufferAttribute(position, i), new Vector3().fromBufferAttribute(normal, i), glows));
  geometry.setAttribute("color", new Float32BufferAttribute(colours, 3));
  return geometry;
}
// ...and the light it's lost in, to be laid over the same shapes
function inLight(geometry: BufferGeometry) {
  const { r, g, b } = new Color(PASSAGE_LIGHT);
  const position = geometry.attributes.position;
  const colours: number[] = [];
  for (let i = 0; i < position.count; i += 1) colours.push(r, g, b, lost(position.getX(i)));
  const same = geometry.clone();
  same.setAttribute("color", new Float32BufferAttribute(colours, 4));
  return same;
}

// ---- The pictures: small, like the rest of the station's (seeded, so they're the same every visit)
function painted(w: number, h: number, draw: (ctx: CanvasRenderingContext2D, random: () => number) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  let state = 4711;
  if (ctx) draw(ctx, () => (state = (state * 16807) % 2147483647) / 2147483647);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  return texture;
}
// A mat of flat strips, two over and two under
function weave(ctx: CanvasRenderingContext2D, random: () => number, top: number, height: number, width: number, [over, under]: [string, string]) {
  const s = 8;
  for (let y = 0; y < height / s; y += 1)
    for (let x = 0; x < width / s; x += 1) {
      const across = (x + y) % 4 < 2;
      const [px, py] = [x * s, top + y * s];
      ctx.fillStyle = across ? over : under;
      ctx.fillRect(px, py, s, s);
      ctx.fillStyle = `rgba(20,10,2,${0.05 + random() * 0.16})`;
      ctx.fillRect(px, py, s, s);
      ctx.fillStyle = "rgba(20,10,2,0.55)";
      if (across) ctx.fillRect(px, py + s - 1, s, 1);
      else ctx.fillRect(px + s - 1, py, 1, s);
      ctx.fillStyle = "rgba(255,230,170,0.2)";
      if (across) ctx.fillRect(px, py, s, 1);
      else ctx.fillRect(px, py, 1, s);
    }
}
// The walls: split bamboo standing side by side to waist height, a rail, and matting over it
const wallPicture = () =>
  painted(128, 128, (ctx, random) => {
    weave(ctx, random, 0, 64, 128, ["#b98d4c", "#8f6830"]);
    for (let x = 0; x < 128; x += 8) {
      const shade = 0.75 + random() * 0.35;
      for (let i = 0; i < 8; i += 1) {
        const round = Math.sin(((i + 0.5) / 8) * Math.PI) * shade;
        ctx.fillStyle = `rgb(${60 + 135 * round},${40 + 100 * round},${14 + 42 * round})`;
        ctx.fillRect(x + i, 68, 1, 60);
      }
      const node = 76 + random() * 40;
      ctx.fillStyle = "rgba(30,16,4,0.7)";
      ctx.fillRect(x, node, 8, 1);
      ctx.fillStyle = "rgba(255,232,170,0.45)";
      ctx.fillRect(x + 1, node + 1, 6, 1);
    }
    ctx.fillStyle = "#5c3a1a";
    ctx.fillRect(0, 60, 128, 8);
    ctx.fillStyle = "#a87b40";
    ctx.fillRect(0, 61, 128, 3);
  });
const roofPicture = () => painted(64, 64, (ctx, random) => weave(ctx, random, 0, 64, 64, ["#86602f", "#66451f"]));
// The floor: boards laid across, worn paler down the middle
const floorPicture = () =>
  painted(64, 128, (ctx, random) => {
    for (let y = 0; y < 128; y += 16) {
      const tone = 0.8 + random() * 0.35;
      ctx.fillStyle = `rgb(${118 * tone},${78 * tone},${42 * tone})`;
      ctx.fillRect(0, y, 64, 16);
      for (let i = 0; i < 9; i += 1) {
        ctx.fillStyle = `rgba(30,14,4,${0.12 + random() * 0.25})`;
        ctx.fillRect(random() * 50 - 8, y + 1 + random() * 13, 12 + random() * 40, 1);
      }
      ctx.fillStyle = "#1c0f06";
      ctx.fillRect(0, y + 15, 64, 1);
      ctx.fillStyle = "rgba(255,220,160,0.18)";
      ctx.fillRect(0, y, 64, 1);
    }
    const worn = ctx.createLinearGradient(0, 0, 64, 0);
    worn.addColorStop(0, "rgba(10,5,2,0.5)");
    worn.addColorStop(0.5, "rgba(255,214,150,0.14)");
    worn.addColorStop(1, "rgba(10,5,2,0.5)");
    ctx.fillStyle = worn;
    ctx.fillRect(0, 0, 64, 128);
  });
// The ribs' picture, its height in three: a pole with its joints (half), the lashings' cord, and a flame's white
const POLE: [number, number] = [0.5, 1];
const CORD: [number, number] = [0.27, 0.48];
const FLAME: [number, number] = [0.05, 0.2];
const polePicture = () =>
  painted(32, 128, (ctx, random) => {
    ctx.fillStyle = "#c79a55";
    ctx.fillRect(0, 0, 32, 64);
    for (let i = 0; i < 26; i += 1) {
      ctx.fillStyle = `rgba(70,40,10,${0.08 + random() * 0.16})`;
      ctx.fillRect(random() * 32, 0, 1, 64);
    }
    [2, 24, 45].forEach((y) => {
      ctx.fillStyle = "#4a2d10";
      ctx.fillRect(0, y, 32, 2);
      ctx.fillStyle = "#f0cf8e";
      ctx.fillRect(0, y + 2, 32, 1);
    });
    for (let y = 64; y < 96; y += 4) {
      ctx.fillStyle = "#7a5a34";
      ctx.fillRect(0, y, 32, 3);
      ctx.fillStyle = "#2a1808";
      ctx.fillRect(0, y + 3, 32, 1);
    }
    ctx.fillStyle = "#fff2cc";
    ctx.fillRect(0, 96, 32, 32);
  });

// ---- The shapes
type Point = { p: Vector3; u: number; v: number; n: Vector3 };
// A strip of the passage, from ring to ring: `points` gives a ring's points across it, from the left
// as you walk in (so that they face inwards: see `flip`)
function strip(points: (at: number, along: number) => Point[], flip: boolean) {
  const rings: Point[][] = [];
  let along = 0;
  let before: Vector3 | null = null;
  const steps = 48;
  for (let i = 0; i <= steps; i += 1) {
    const at = (i / steps) * LAST;
    const { middle } = sectionAt(at);
    if (before) along += before.distanceTo(middle);
    before = middle;
    rings.push(points(at, along));
  }
  const across = rings[0].length;
  const [position, normal, uv, index]: number[][] = [[], [], [], []];
  rings.flat().forEach(({ p, u, v, n }) => {
    position.push(p.x, p.y, p.z);
    normal.push(n.x, n.y, n.z);
    uv.push(u, v);
  });
  for (let i = 0; i < steps; i += 1)
    for (let j = 0; j < across - 1; j += 1) {
      const a = i * across + j;
      const [b, c, d] = [a + 1, a + across, a + across + 1];
      index.push(...(flip ? [a, c, b, b, c, d] : [a, b, c, b, d, c]));
    }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(position, 3));
  geometry.setAttribute("normal", new Float32BufferAttribute(normal, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  return geometry;
}
// How much of its height is wall: all of it in the cupboard, square like the doorway, and then the
// roof lifts to a low ridge
const wallUp = (at: number) => 1 - 0.2 * Math.min(1, Math.max(0, (at - 1) / 1.6));
const spot = (at: number, side: number, up: number) => {
  const { middle, right, w, h } = sectionAt(at);
  return middle.clone().addScaledVector(right, (side * w) / 2).addScaledVector(UP, up * h);
};
const floorStrip = () =>
  strip((at, along) => [-1, -0.5, 0, 0.5, 1].map((side) => ({ p: spot(at, side, 0), u: (side + 1) / 2, v: along / 1.1, n: UP })), false);
const wallStrip = (side: 1 | -1) =>
  strip((at, along) => {
    const n = sectionAt(at).right.multiplyScalar(-side);
    return [0, 0.25, 0.5, 0.75, 1].map((k) => ({ p: spot(at, side, k * wallUp(at)), u: along / 0.9, v: k, n }));
  }, side < 0);
const roofStrip = () =>
  strip((at, along) => [[-1, 1], [-0.5, 0.3], [0, 0], [0.5, 0.3], [1, 1]].map(([side, low]) => [side, 1 - low * (1 - wallUp(at))]).map(([side, up]) => ({ p: spot(at, side, up), u: side, v: along / 0.6, n: UP.clone().negate() })), true);

// A round pole from a to b, wrapped in one band of the ribs' picture
function pole(a: Vector3, b: Vector3, thick: number, band: [number, number], thickAtB = thick, sides = 7) {
  const geometry = new CylinderGeometry(thickAtB, thick, a.distanceTo(b), sides, band === POLE ? 4 : 1, band === POLE);
  const uv = geometry.attributes.uv;
  for (let i = 0; i < uv.count; i += 1) uv.setY(i, band[0] + uv.getY(i) * (band[1] - band[0]));
  geometry.applyQuaternion(new Quaternion().setFromUnitVectors(UP, b.clone().sub(a).normalize()));
  geometry.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return geometry;
}

const flat = (map: Texture) => new MeshBasicMaterial({ map, vertexColors: true, fog: false });

// `glow`: the station's round soft glow
export function buildTikiPassage(glow: Texture) {
  const group = new Group();
  group.visible = false; // (not till the door's ajar)
  const add = (geometry: BufferGeometry, material: Material, order: number) => {
    const mesh = new Mesh(geometry, material);
    mesh.renderOrder = order;
    mesh.layers.enable(PASSAGE_LAYER);
    mesh.raycast = () => undefined; // (taps are for the door)
    group.add(mesh);
    return mesh;
  };

  const flames = TORCHES.map(([rib, side]) => {
    const { ahead } = sectionAt(RIBS[rib]);
    return { foot: spot(RIBS[rib], side * 0.84, 0.36), at: spot(RIBS[rib], side * 0.76, 0.7).addScaledVector(ahead, -0.04) };
  });
  const glows: Glow[] = [
    ...flames.map(({ at }) => ({ at: at.clone().add(new Vector3(0, 0.05, 0)), power: 1.5, reach: 0.42 })),
    { at: new Vector3(2.1, -0.25, -5.58), power: 5, reach: 0.9 },
    { at: new Vector3(1.0, -0.25, -5.3), power: 3.6, reach: 1.05 }, // (and what of it's thrown about the bend)
    { at: new Vector3(-0.35, 0.4, -0.75), power: 0.55, reach: 0.6 }, // (what of all that reaches the doorway)
  ];

  // The bamboo: a post either side and a beam over at every rib, lashed where they cross, and the torches
  const parts: BufferGeometry[] = [];
  RIBS.forEach((at) => {
    const beam = [-1.02, 1.02].map((side) => spot(at, side, 0.84));
    parts.push(pole(beam[0], beam[1], 0.026, POLE));
    [-1, 1].forEach((side) => {
      const [foot, head] = [spot(at, side * 0.93, 0), spot(at, side * 0.93, 0.92)];
      parts.push(pole(foot, head, 0.03, POLE, 0.026));
      const knot = spot(at, side * 0.93, 0.84);
      parts.push(pole(knot.clone().addScaledVector(UP, -0.045), knot.clone().addScaledVector(UP, 0.045), 0.04, CORD));
      const inward = sectionAt(at).right.multiplyScalar(-side);
      parts.push(pole(knot.clone().addScaledVector(inward, 0.02), knot.clone().addScaledVector(inward, 0.075), 0.036, CORD));
    });
  });
  flames.forEach(({ foot, at }) => {
    const rim = at.clone().addScaledVector(UP, -0.05);
    const cup = rim.clone().lerp(foot, 0.32);
    parts.push(pole(foot, cup, 0.014, POLE, 0.016));
    parts.push(pole(cup, rim, 0.022, CORD, 0.05));
  });
  const bamboo = bakeLight(mergeGeometries(parts), glows);
  // (each flame a bright drop, its own light)
  const drops = mergeGeometries(
    flames.flatMap(({ at }) => {
      const [low, wide, tip] = [-0.055, -0.01, 0.1].map((up) => at.clone().addScaledVector(UP, up));
      return [pole(low, wide, 0.018, FLAME, 0.03), pole(wide, tip, 0.03, FLAME, 0.002)];
    })
  );
  const bright: number[] = [];
  for (let i = 0; i < drops.attributes.position.count; i += 1) bright.push(1.1, 0.86, 0.5);
  drops.setAttribute("color", new Float32BufferAttribute(bright, 3));

  const [floor, walls, roof] = [floorStrip(), mergeGeometries([wallStrip(-1), wallStrip(1)]), roofStrip()].map((each) => bakeLight(each, glows));
  add(floor, flat(floorPicture()), -20);
  add(walls, flat(wallPicture()), -20);
  add(roof, flat(roofPicture()), -20);
  const haze = mergeGeometries([floor, walls, roof, bamboo].map(inLight));
  // (blended by hand, so it's still drawn with the solid things)
  const over = { blending: CustomBlending, blendSrc: SrcAlphaFactor, blendDst: OneMinusSrcAlphaFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor } as const;
  add(haze, new MeshBasicMaterial({ vertexColors: true, ...over, depthWrite: false, fog: false }), -19);
  add(mergeGeometries([bamboo, drops]), flat(polePicture()), -20);

  // The far end: nothing but light, one flat colour, which the page's cover takes up from (tikiCover.ts)
  const far = sectionAt(LAST);
  const light = new PlaneGeometry(far.w * 1.1, far.h * 1.1).rotateY(-Math.PI / 2);
  light.translate(far.middle.x, far.middle.y + far.h / 2, far.middle.z);
  add(light, new MeshBasicMaterial({ color: PASSAGE_LIGHT, fog: false }), -20);

  // The glows round the flames
  const halos = mergeGeometries([
    ...flames.map(({ at }) => new PlaneGeometry(0.62, 0.62).translate(at.x, at.y, at.z + 0.06)),
  ]);
  add(halos, new MeshBasicMaterial({ map: glow, color: "#d8772c", blending: AdditiveBlending, depthWrite: false, fog: false }), -19);

  // The doorway, into the depth buffer only (see the top)
  const doorway = new Mesh(new PlaneGeometry(DOORWAY.w, DOORWAY.h), new MeshBasicMaterial({ colorWrite: false, depthFunc: AlwaysDepth, fog: false }));
  doorway.position.set(DOORWAY.x, DOORWAY.y, DOORWAY.z);
  doorway.renderOrder = -18;
  doorway.raycast = () => undefined;
  group.add(doorway);
  return group;
}
