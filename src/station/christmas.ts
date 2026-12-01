import {
  AdditiveBlending,
  BoxGeometry,
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  type Material,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type Object3D,
  PlaneGeometry,
  Points,
  PointsMaterial,
  Quaternion,
  ShaderMaterial,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  Vector3,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { buildLights, type Bulb } from "./christmasLights.ts";
import { CHRISTMAS_META as meta, WINTER_META } from "./christmasMeta.ts";
import { mergeFixedParts } from "../pages/ArcadeV2/mergeParts.ts";
import { glowMap, paint, stationSeason, type StationShape } from "./halloween.ts";
import { pushByTurn, swing, SWING_MOST, type Swinging, turnWatcher } from "./swing.ts";

// Christmas decorations for the station, from Thanksgiving to December 31: fir garland swagged
// along the walls, over the ticket window, along the railing and round the lamp post across the
// tracks, with strings of big bulbs that blink and change colour (christmasLights.ts); wreaths; a
// tall tree at the platform's end with presents and a toy train; poinsettias, candy canes and
// nutcrackers about the place; a big snow globe on the lockers, candles and a cottage beside it; a
// little tree, a candy jar and stockings at the ticket counter; a snowman by the board and one out
// in the fields; paper snowflakes hung from the canopy; snow on three of the signs and a ribbon on
// the clock. The ceiling lamps go between red and green (StationScene). The props are Blender
// models (art/station/build_christmas.py and build_winter.py).
// Outside it snows, and the snow lies on the fields; the rug in the middle is a winter one
// (StationScene). Everything else is in this file; to take them down for good, delete it and
// the lines marked CHRISTMAS in StationScene.

export function isChristmasSeason(now = new Date()) {
  return stationSeason(now) === "christmas";
}

// Snow lying on the fields and over the line, for StationScene: the textures, and the colour
// they're lit by at night (moonlit blue) and by day (StationScene's fields are painted dark and
// multiplied well past white by day; snow is painted light, so its day colour stays near white)
export function snowyGround() {
  const drift = (base: string, dots: string[], count: number, size: number) =>
    paint(256, 256, (ctx, w, h) => {
      ctx.fillStyle = base;
      ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < count; i += 1) {
        ctx.fillStyle = dots[i % dots.length];
        ctx.fillRect(Math.random() * w, Math.random() * h, size, size);
      }
    });
  const fields = drift("#dfe5ee", ["#c9d1de", "#eef2f7", "#bfc9d8", "#f6f8fb", "#d3dae5"], 2600, 3);
  // (the line: snow over the gravel, the stones showing through here and there)
  const ballast = drift("#cfd6e0", ["#5a5550", "#e8edf3", "#3e3a36", "#b8c1cd"], 900, 2);
  return { fields, ballast, night: "#6f7c96", day: "#d8dde6" };
}

// The rug in the middle of the platform, for the season: deep red, a green border with a white
// stitch round it, a ring of snowflakes and a big one in the middle, worn pale where you stand
export function christmasRugTexture() {
  return paint(512, 512, (ctx, w) => {
    const c = w / 2;
    const ring = (r: number, colour: string) => {
      ctx.fillStyle = colour;
      ctx.beginPath();
      ctx.arc(c, c, r, 0, Math.PI * 2);
      ctx.fill();
    };
    ring(c, "#173c26");
    ring(c - 14, "#245a36");
    ring(c - 34, "#173c26");
    ring(c - 40, "#8e1c22");
    ring(c - 92, "#a8262a");
    ring(c - 98, "#e8dcc4");
    ring(c - 103, "#a8262a");
    // A white stitch round the border
    ctx.strokeStyle = "#efe6d2";
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.arc(c, c, c - 24, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    const flake = (x: number, y: number, r: number, width: number) => {
      ctx.strokeStyle = "#f4efe2";
      ctx.lineWidth = width;
      ctx.lineCap = "round";
      for (let k = 0; k < 6; k += 1) {
        const a = (k / 6) * Math.PI * 2;
        const ex = Math.cos(a);
        const ey = Math.sin(a);
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + ex * r, y + ey * r);
        ctx.stroke();
        // (two little branches on each arm)
        [0.45, 0.7].forEach((along) => {
          const bx = x + ex * r * along;
          const by = y + ey * r * along;
          [-1, 1].forEach((side) => {
            const b = a + side * 0.75;
            ctx.beginPath();
            ctx.moveTo(bx, by);
            ctx.lineTo(bx + Math.cos(b) * r * 0.28, by + Math.sin(b) * r * 0.28);
            ctx.stroke();
          });
        });
      }
    };
    // A ring of snowflakes between the border and the middle, and a big one in the middle
    for (let i = 0; i < 12; i += 1) {
      const a = (i / 12) * Math.PI * 2;
      flake(c + Math.cos(a) * (c - 66), c + Math.sin(a) * (c - 66), 15, 3);
    }
    flake(c, c, 92, 7);
    // Gold studs between the flakes
    for (let i = 0; i < 12; i += 1) {
      const a = ((i + 0.5) / 12) * Math.PI * 2;
      const x = c + Math.cos(a) * (c - 66);
      const y = c + Math.sin(a) * (c - 66);
      ctx.fillStyle = "#d8a23a";
      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    const worn = ctx.createRadialGradient(c, c, 8, c, c, c - 100);
    worn.addColorStop(0, "rgba(230,200,190,0.28)");
    worn.addColorStop(1, "rgba(230,200,190,0)");
    ctx.fillStyle = worn;
    ctx.fillRect(0, 0, w, w);
    for (let i = 0; i < 9000; i += 1) {
      ctx.fillStyle = Math.random() < 0.5 ? "rgba(0,0,0,0.12)" : "rgba(255,240,230,0.06)";
      ctx.fillRect(Math.random() * w, Math.random() * w, 2, 2);
    }
  });
}

// Three of the station's signs, frosted over: the same words and the same kind of sign (blue
// enamel, the picture house's dark board, the event's strip over its poster), pale
// lettering edged in the dark so it reads from across the platform, and frost creeping in
// from the corners. (the snow and icicles on them are models: see `signs` below)
export function winterSign(kind: "station" | "arcade" | "event", text: string) {
  const look = {
    station: { size: [1024, 174], back: ["#1d4388", "#0c2352"], border: "#cfe4fa", letters: ["#ffffff", "#e3f2ff"], font: 106, margin: 120 },
    arcade: { size: [512, 128], back: ["#33405e", "#171d33"], border: "#a9cdf0", letters: ["#fff6dc", "#ffd48a"], font: 92, margin: 44 },
    event: { size: [512, 98], back: ["#1f7045", "#0d4227"], border: "#bfe6d4", letters: ["#ffffff", "#d5f0ff"], font: 64, margin: 40 },
  }[kind];
  return paint(look.size[0], look.size[1], (ctx, w, h) => {
    const back = ctx.createLinearGradient(0, 0, 0, h);
    back.addColorStop(0, look.back[0]);
    back.addColorStop(1, look.back[1]);
    ctx.fillStyle = back;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = look.border;
    ctx.lineWidth = 6;
    ctx.strokeRect(9, 9, w - 18, h - 18);
    // Frost: ferns of ice growing in from each corner, thinning as they go
    ctx.lineCap = "round";
    const fern = (x: number, y: number, angle: number, length: number, width: number) => {
      if (length < 4) return;
      const ex = x + Math.cos(angle) * length;
      const ey = y + Math.sin(angle) * length;
      ctx.lineWidth = width;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(ex, ey);
      ctx.stroke();
      [0.35, 0.65, 0.9].forEach((k) =>
        [-1, 1].forEach((side) => fern(x + (ex - x) * k, y + (ey - y) * k, angle + side * 0.8, length * 0.34, width * 0.6))
      );
    };
    [[0, 0, 0], [w, 0, Math.PI / 2], [w, h, Math.PI], [0, h, -Math.PI / 2]].forEach(([x, y, turn]) => {
      const haze = ctx.createRadialGradient(x, y, 0, x, y, h * 0.5);
      haze.addColorStop(0, "rgba(200,228,255,0.5)");
      haze.addColorStop(1, "rgba(200,228,255,0)");
      ctx.fillStyle = haze;
      ctx.fillRect(0, 0, w, h);
      ctx.strokeStyle = "rgba(205,232,255,0.5)";
      [0.15, 0.55, 0.95, 1.4].forEach((a, i) => fern(x, y, turn + a, h * (i % 2 ? 0.34 : 0.48), 2.5));
    });
    // The name, over the frost
    const ink = ctx.createLinearGradient(0, h * 0.25, 0, h * 0.8);
    ink.addColorStop(0, look.letters[0]);
    ink.addColorStop(1, look.letters[1]);
    ctx.font = `700 ${look.font}px Georgia, serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineJoin = "round";
    ctx.lineWidth = 12;
    ctx.strokeStyle = look.back[1];
    ctx.strokeText(text, w / 2, h / 2 + 4, w - look.margin);
    ctx.fillStyle = ink;
    ctx.fillText(text, w / 2, h / 2 + 4, w - look.margin);
  });
}

// A spray of fir: a stem down the middle, needles off it both ways, dark and light greens
function boughTexture() {
  return paint(128, 64, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    const greens = ["#1f4a2a", "#2a5e34", "#173a22", "#3a7040"];
    ctx.lineCap = "round";
    for (let side = -1; side <= 1; side += 2) {
      for (let x = 4; x < w - 6; x += 3) {
        // (shorter towards the tip)
        const reach = (h * 0.46 * (1 - (x / w) * 0.55)) * (0.75 + Math.random() * 0.25);
        ctx.strokeStyle = greens[Math.floor(Math.random() * greens.length)];
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x, h / 2);
        ctx.lineTo(x + reach * 0.55, h / 2 + side * reach);
        ctx.stroke();
      }
    }
    ctx.strokeStyle = "#3a2a18";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w - 4, h / 2);
    ctx.stroke();
  });
}

// Moves a sub-assembly's meshes into `group` with its placing baked into each, so they can be
// merged with everything else (see mergeFixedParts): the sub-assembly must only turn and move
// (no scaling), and its meshes keep their own scale
function bake(group: Group, sub: Group) {
  sub.updateMatrix();
  [...sub.children].forEach((child) => {
    child.applyMatrix4(sub.matrix);
    group.add(child);
  });
}

// The props are models (art/station/build_christmas.py makes them in Blender), loaded once
// and placed by name; the lights and the candle flames are made here, so they can twinkle
// (the second set: art/station/build_winter.py)
const MODELS = ["/models/Christmas.glb", "/models/ChristmasWinter.glb"];

// Puts a copy of a prop where it goes: at (x, y, z), turned `turn` about the vertical, scaled
type Placing = [name: string, x: number, y: number, z: number, turn?: number, scale?: number, dip?: number];

// Where the rise in the snow is, out past the railing: right of the signal as you look out from the
// bench, well clear of the line and the trees
const RISE: [number, number, number] = [-13.7, -0.9, 1.02];

// What else of the station's the decorations go on: the signs the snow lies on (by the name of
// each one's snow), where the clock hangs (its bracket on the wall), the foot of the lamp post
// across the tracks, and the fields' ground
export type Dressed = {
  signs: Record<string, Object3D>;
  clockAt: [number, number, number];
  lampPostAt: [number, number, number];
  ground: Material;
};

// Paper snowflakes, hung on threads all about the canopy: above the signs and the garland as
// you see them from where you stand, and clear of the lamps. [x, y, z, how wide, which design]
const FLAKES: [number, number, number, number, number][] = [
  // before the board
  [-1.75, 3.5, 0.1, 0.32, 0], [-0.1, 3.62, -0.15, 0.28, 1], [-1.5, 3.68, -0.55, 0.24, 2], [0.35, 3.42, 0.45, 0.3, 3],
  // towards the platform's end
  [-2.5, 3.5, 0.7, 0.32, 1], [-3.1, 3.42, 1.0, 0.28, 3], [-2.95, 3.66, -0.1, 0.26, 0], [-3.9, 3.5, 1.35, 0.32, 2], [-4.6, 3.62, 2.1, 0.28, 1],
  // towards the ticket counter
  [1.0, 3.6, 0.35, 0.28, 2], [1.45, 3.42, 1.05, 0.32, 0], [2.2, 3.62, 0.2, 0.26, 3], [2.3, 3.5, 1.5, 0.28, 1], [3.3, 3.62, 1.9, 0.28, 0],
  // and towards the tracks, either side of the plaque over the arch
  [-1.65, 3.32, 2.64, 0.28, 3], [-0.15, 3.45, 2.64, 0.26, 2],
];

// The snow globe's glass: clear, but for its rim and the shine of the room's lamps on it.
// (one plain see-through draw: no second look at the scene, as real glass would need)
function globeGlass() {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      varying vec3 vNormalEye;
      varying vec3 vEye;
      void main() {
        vec4 eye = modelViewMatrix * vec4(position, 1.0);
        vEye = -eye.xyz;
        vNormalEye = normalMatrix * normal;
        gl_Position = projectionMatrix * eye;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vNormalEye;
      varying vec3 vEye;
      void main() {
        vec3 n = normalize(vNormalEye);
        float rim = pow(1.0 - clamp(dot(n, normalize(vEye)), 0.0, 1.0), 2.4);
        float shine = smoothstep(0.93, 0.97, dot(n, normalize(vec3(-0.5, 0.62, 0.6)))) * 0.75
          + smoothstep(0.985, 0.995, dot(n, normalize(vec3(0.62, -0.3, 0.72)))) * 0.45;
        vec3 colour = mix(vec3(0.36, 0.55, 0.74), vec3(0.95, 0.98, 1.0), shine);
        gl_FragColor = vec4(colour, clamp(0.07 + rim * 0.7 + shine, 0.0, 0.9));
        #include <colorspace_fragment>
      }`,
  });
}

export function buildChristmas({ wallZ, sideX, endX, ceilingY, ticketsAt, lockersTop }: StationShape, dressed: Dressed, warm?: (object: Object3D) => Promise<unknown>) {
  const group = new Group();
  const hookY = ceilingY - 0.11; // (low enough that its needles are off the canopy)
  const needles = new MeshStandardMaterial({ map: boughTexture(), transparent: true, alphaTest: 0.35, side: DoubleSide, roughness: 0.9, emissive: "#0c2412", emissiveIntensity: 0.6 });
  const bulbs: Bulb[] = [];
  // (hung by hand, so each leans its own way off `dir`, the way its string points them)
  const DOWN = new Vector3(0, -1, 0);
  const bulb = (at: Vector3, dir = DOWN, size = 1) =>
    bulbs.push({ at, dir: dir.clone().normalize().add(new Vector3(Math.random() - 0.5, 0, Math.random() - 0.5).multiplyScalar(0.5)), size });

  // The ticket counter's own frame of reference: x along the counter, z out towards the
  // visitor, y up from the floor (the counter faces back along the platform)
  const counter = new Group();
  counter.position.set(ticketsAt[0], 0, ticketsAt[2]);
  counter.rotation.y = -Math.PI / 2;
  counter.updateMatrixWorld();
  const atCounter = (x: number, y: number, z: number) => new Vector3(x, y, z).applyMatrix4(counter.matrixWorld);
  const counterTop = ticketsAt[1];

  // Garland: swags of fir rope along the walls' tops, a bow at each hook, bulbs hung along them.
  // Each swag is the model's one swag, stretched a little to fit its stretch of wall
  const swagBulbs = meta.swagBulbs.map(([x, y, z]) => new Vector3(x, y, z));
  const swags: Placing[] = [];
  const bows: Placing[] = [];
  // (along a wall from `from` to `to`, `turn` facing out from it)
  // (`dip`: how deep its swags hang, 1 as modelled: less along the walls' tops, clear of the signs)
  const garland = (from: Vector3, to: Vector3, turn: number, span = meta.swagLength, bowed = true, dip = 1) => {
    const length = from.distanceTo(to);
    const count = Math.max(1, Math.round(length / span));
    const stretch = length / count / meta.swagLength;
    const along = to.clone().sub(from).normalize();
    for (let i = 0; i < count; i += 1) {
      const start = from.clone().addScaledVector(along, (length * i) / count);
      swags.push(["GarlandSwag", start.x, start.y, start.z, turn, stretch, dip]);
      if (bowed) bows.push(["GarlandBow", start.x, start.y, start.z, turn]);
      const place = new Matrix4().makeRotationY(turn).scale(new Vector3(stretch, dip, 1)).setPosition(start);
      swagBulbs.forEach((point) => bulb(point.clone().applyMatrix4(place), DOWN, 1.5));
    }
    if (bowed) bows.push(["GarlandBow", to.x, to.y, to.z, turn]);
  };
  garland(new Vector3(endX + 0.3, hookY, wallZ + 0.1), new Vector3(sideX - 0.25, hookY, wallZ + 0.1), 0, undefined, true, 0.75);
  garland(new Vector3(sideX - 0.1, hookY, wallZ + 0.25), new Vector3(sideX - 0.1, hookY, wallZ + 4.2), -Math.PI / 2, undefined, true, 0.75);
  // One over the ticket window, and along the railing at the platform's end (facing in)
  garland(atCounter(-0.75, 2.14, 0.1), atCounter(0.75, 2.14, 0.1), -Math.PI / 2, 1.5);
  const railX = endX + 0.12;
  // (as far as the tree; a swag facing this way runs back towards the wall, so it's hung from the far end)
  garland(new Vector3(railX, 1.08, 2.72), new Vector3(railX, 1.08, -0.4), Math.PI / 2, 0.9, false); // (no bows: seen from the bench they're right in your face)

  // Lights round the ticket window's frame, up one side and down the other, standing out from it
  const outOfWall = new Vector3(-1, 0.3, 0);
  [-0.8, 0.8].forEach((x) => {
    for (let i = 0; i <= 8; i += 1) bulb(atCounter(x, 1.14 + (i / 8) * 0.88, 0.1), outOfWall, 0.9);
  });
  // A string looped along the railing's handrail
  {
    const from = -0.4;
    const to = 2.7;
    const n = 16;
    for (let i = 0; i <= n; i += 1) {
      const k = i / n;
      const sag = Math.abs(Math.sin(k * Math.PI * 4)) * 0.07;
      bulb(new Vector3(railX + 0.02, 0.96 - sag, from + k * (to - from)), DOWN, 1.1);
    }
  }

  // The tree, at the platform's end: between the lockers' corner, the railing and the bench, its
  // lights wound round it on its boughs
  const treeX = endX + 0.74;
  const treeZ = wallZ + 1.18;
  const tree = WINTER_META.tallTree;
  tree.bulbs.forEach(([x, y, z]) => bulb(new Vector3(treeX + x, y, treeZ + z), new Vector3(x, 0.12, z), 0.95));
  // The star's glow
  const starGlow = new Sprite(new SpriteMaterial({ map: glowMap, color: "#ffd060", transparent: true, opacity: 0.45, blending: AdditiveBlending, depthWrite: false }));
  starGlow.scale.set(0.7, 0.7, 1);
  starGlow.position.set(treeX, tree.starY, treeZ + 0.02);
  group.add(starGlow);

  // A wreath: sprays round a ring, red berries in clumps, a red bow at the bottom. Built
  // facing +z, then turned to face out from its wall
  const red = new MeshStandardMaterial({ color: "#c8202a", roughness: 0.55, emissive: "#3a0608" });
  const berry = new SphereGeometry(0.018, 6, 5);
  const spray = new PlaneGeometry(0.3, 0.15);
  const wreath = (x: number, y: number, z: number, turn: number, radius: number) => {
    const sub = new Group();
    const sprays = 16;
    for (let i = 0; i < sprays; i += 1) {
      const angle = (i / sprays) * Math.PI * 2;
      [0, 1].forEach((layer) => {
        const mesh = new Mesh(spray, needles);
        mesh.scale.setScalar(radius * 2.4);
        mesh.position.set(Math.cos(angle) * radius, Math.sin(angle) * radius, 0.01 + layer * 0.02);
        mesh.rotation.set(layer ? 0.5 : -0.3, layer ? -0.4 : 0.3, angle + Math.PI / 2 + (layer ? 0.4 : 0));
        sub.add(mesh);
      });
    }
    for (let i = 0; i < 7; i += 1) {
      const angle = 0.6 + (i / 7) * Math.PI * 1.7;
      [0, 1, 2].forEach((k) => {
        const one = new Mesh(berry, red);
        one.position.set(Math.cos(angle) * radius + (k - 1) * 0.022, Math.sin(angle) * radius + (k === 1 ? 0.02 : 0), 0.06);
        sub.add(one);
      });
    }
    // The bow: two loops and two tails
    [-1, 1].forEach((side) => {
      const loop = new Mesh(new BoxGeometry(0.11, 0.07, 0.02), red);
      loop.position.set(side * 0.06, -radius, 0.07);
      loop.rotation.z = side * 0.35;
      const tail = new Mesh(new BoxGeometry(0.035, 0.16, 0.012), red);
      tail.position.set(side * 0.04, -radius - 0.09, 0.065);
      tail.rotation.z = side * 0.25;
      sub.add(loop, tail);
    });
    const knot = new Mesh(new BoxGeometry(0.04, 0.05, 0.03), red);
    knot.position.set(0, -radius, 0.08);
    sub.add(knot);
    sub.position.set(x, y, z);
    sub.rotation.y = turn;
    bake(group, sub);
  };
  // On the side wall by the corner (the posters have the wall over the ticket window), and on
  // the back wall between the events poster and the pigeonholes
  // (each in the middle of its clear stretch of wall, its sprays off everything round it)
  wreath(sideX - 0.05, 2.45, wallZ + 0.58, -Math.PI / 2, 0.22);
  wreath(2.08, 2.2, wallZ + 0.05, 0, 0.2);
  mergeFixedParts(group, [starGlow]);

  // Where the props go
  const [lockersX, lockersY, lockersZ] = lockersTop;
  const GLOBE: [number, number, number] = [lockersX, lockersY, lockersZ + 0.015];
  const [postX, postY, postZ] = dressed.lampPostAt;
  WINTER_META.poleBulbs.forEach(([x, y, z]) => bulb(new Vector3(postX - x, postY + y, postZ - z), new Vector3(-x, -0.32, -z), 1.7)); // (hanging down, their sockets off the post)
  const onCounter = (name: string, x: number, z: number, turn = 0, scale = 1): Placing => {
    const at = atCounter(x, counterTop, z);
    return [name, at.x, at.y, at.z, turn - Math.PI / 2, scale];
  };
  const hungOnCounter = (name: string, x: number): Placing => {
    const at = atCounter(x, 1.03, 0.5);
    return [name, at.x, at.y, at.z, -Math.PI / 2];
  };
  const props: Placing[] = [
    ...swags,
    ...bows,
    ["XmasTreeTall", treeX, 0, treeZ, 0.9],
    ["Presents", treeX, 0, treeZ, 1.45, 1.2], // (round the tree's foot, facing into the room)
    ["ToyTrain", lockersX + 0.25, 0, lockersZ + 0.62, 0.25],
    // On top of the lockers: the big snow globe, candles and a village cottage either side of it
    ["BigGlobe", ...GLOBE, 0.35],
    ["CandleCluster", lockersX - 0.5, lockersY, lockersZ + 0.02, 0.2],
    ["VillageHouse", lockersX + 0.5, lockersY, lockersZ + 0.02, -0.2],
    // Poinsettias about the floor: under the board, beside the events table, by the bench
    ["PoinsettiaPot", -1.42, 0, wallZ + 0.44, 0.5],
    ["PoinsettiaPot", -0.54, 0, wallZ + 0.44, 1.9],
    ["PoinsettiaPot", 2.26, 0, wallZ + 0.36, 2.6, 1.05],
    ["PoinsettiaPot", endX + 0.72, 0, 2.7, 0.9, 1.1],
    // A snowman in a conductor's cap, right of the board: in the gap before the flyers' cupboard
    // (its left door swings round in front of him)
    ["SnowmanConductor", 0.2, 0, wallZ + 0.36, -0.35],
    // Garland wound round the lamp post across the tracks (turned so it's behind the post where
    // the fence's rail passes), and a ribbon on the clock
    ["PoleGarland", ...dressed.lampPostAt, Math.PI],
    ["ClockRibbon", ...dressed.clockAt],
    // Candy canes under the board's ends. Its papers are HTML, drawn over everything in the
    // scene, so whatever stands there has to stay below them as you see it, or they cut it off
    ["CandyCane", -1.88, 0, wallZ + 0.4, 0.2, 1.5],
    ["CandyCane", -0.1, 0, wallZ + 0.4, Math.PI - 0.2, 1.5],
    // A gingerbread man on the bench, by the radio
    ["Gingerbread", endX + 1.2, 0.49, 0.55, Math.PI / 2],
    // The ticket shop: nutcrackers either side of the counter, and a little on it
    (() => { const at = atCounter(-1.12, 0, 0.35); return ["NutcrackerSoldier", at.x, 0, at.z, -Math.PI / 2, 2] as Placing; })(),
    (() => { const at = atCounter(1.12, 0, 0.35); return ["NutcrackerSoldier", at.x, 0, at.z, -Math.PI / 2, 2] as Placing; })(),
    // And their king, left of the arcade, under the cartridge rack
    ["NutcrackerKing", -4.02, 0, wallZ + 0.42, 0.35, 2.15],
    // (only these two on it: the clerk's hand rests, drums and beckons at x 0.28 to 0.54)
    onCounter("MiniTree", -0.66, 0.3),
    onCounter("CandyJar", 0.74, 0.3),
    hungOnCounter("Stocking", -0.45),
    hungOnCounter("Stocking", 0.45),
  ];

  // The paper snowflakes' threads, from the canopy (the flakes themselves are models, hung once
  // they're in). One draw; coloured by the copy, so they use the signs' bulbs' shader
  const threads = new InstancedMesh(new BoxGeometry(0.004, 1, 0.004).translate(0, -0.5, 0), new MeshBasicMaterial({ color: "#ffffff", fog: false }), FLAKES.length);
  threads.name = "FlakeThreads";
  threads.frustumCulled = false;
  const threadColour = new Color("#8d887e");
  FLAKES.forEach((_, i) => threads.setColorAt(i, threadColour));
  // Each swings with its thread, as one piece from where it's fixed, as the Halloween
  // streamers do when you turn: across the platform, towards the way they went. None
  // goes so far that its edge reaches the canopy
  const swings: Swinging[] = FLAKES.map(([, y, , size]) => ({ angle: 0, speed: 0, most: Math.min(SWING_MOST, Math.acos((size / 2 + 0.05) / (ceilingY - y))) }));
  const turnedBy = turnWatcher();
  let swungAt = -1;
  // (true while any is moving. Asked for less motion, they aren't set off, as the streamers aren't)
  const swingFlakes = (t: number, yaw?: number) => {
    const dt = swungAt < 0 ? 0 : Math.min(t - swungAt, 0.05);
    swungAt = t;
    const turned = yaw === undefined ? 0 : turnedBy(yaw);
    let moving = false;
    swings.forEach((one, i) => {
      if (turned) pushByTurn(one, turned, i, 1);
      if (swing(one, dt)) moving = true;
    });
    return moving;
  };
  const flakes: { mesh: InstancedMesh; hung: number[] }[] = [];
  const flakeAt = new Vector3();
  const flakeTurn = new Quaternion();
  const flakeSize = new Vector3();
  const flakePlace = new Matrix4();
  const flakeTilt = new Quaternion();
  const UP = new Vector3(0, 1, 0);
  const ALONG = new Vector3(0, 0, 1); // (what they swing about)
  const hangThreads = () => {
    FLAKES.forEach(([x, y, z, size], i) => {
      flakeTilt.setFromAxisAngle(ALONG, swings[i].angle);
      threads.setMatrixAt(i, flakePlace.compose(flakeAt.set(x, ceilingY, z), flakeTilt, flakeSize.set(1, ceilingY - y - size * 0.46, 1)));
    });
    threads.instanceMatrix.needsUpdate = true;
  };
  hangThreads();
  // (each slowly round its thread one way and back, as paper does on a string)
  const turnFlakes = (t: number) =>
    flakes.forEach(({ mesh, hung }) => {
      hung.forEach((which, i) => {
        const [x, y, z, size] = FLAKES[which];
        const { angle } = swings[which];
        const drop = ceilingY - y;
        // (facing more or less where you stand, so none is ever edge-on for long)
        const facing = Math.atan2(-0.9 - x, 2 - z);
        flakeTurn.setFromAxisAngle(UP, facing + Math.sin(t * 0.32 + which * 1.7) * 0.6);
        flakeTurn.premultiply(flakeTilt.setFromAxisAngle(ALONG, angle));
        flakeAt.set(x + Math.sin(angle) * drop, ceilingY - Math.cos(angle) * drop, z);
        mesh.setMatrixAt(i, flakePlace.compose(flakeAt, flakeTurn, flakeSize.setScalar(size)));
      });
      mesh.instanceMatrix.needsUpdate = true;
    });

  // The snow falling in the globe, round and round
  const globeSnow: { x: number; z: number; from: number; speed: number; drift: number }[] = [];
  const { radius: globeR, centre: globeY, floor: globeFloor } = WINTER_META.globe;
  while (globeSnow.length < 60) {
    const [x, z] = [(Math.random() * 2 - 1) * globeR * 0.8, (Math.random() * 2 - 1) * globeR * 0.8];
    if (Math.hypot(x, z) < globeR * 0.8) globeSnow.push({ x, z, from: Math.random(), speed: 0.05 + Math.random() * 0.05, drift: Math.random() * 6 });
  }
  const snowSpots = new Float32BufferAttribute(new Float32Array(globeSnow.length * 3), 3);
  const snowGeometry = new BufferGeometry().setAttribute("position", snowSpots);
  const globeFlakes = new Points(snowGeometry, new PointsMaterial({ color: "#ffffff", size: 0.014 }));
  globeFlakes.position.set(...GLOBE);
  globeFlakes.frustumCulled = false;
  const fallInGlobe = (t: number) => {
    globeSnow.forEach(({ x, z, from, speed, drift }, i) => {
      const across = Math.hypot(x, z) + 0.012;
      const top = globeY + Math.sqrt(Math.max(globeR * globeR * 0.93 - across * across, 0));
      const k = (from + t * speed * 1.6) % 1;
      snowSpots.setXYZ(i, x + Math.sin(t * 0.7 + drift) * 0.008, top + (globeFloor - top) * k, z + Math.cos(t * 0.6 + drift) * 0.008);
    });
    snowSpots.needsUpdate = true;
  };

  // Candle flames: on the lockers and on the counter, each wick's flame and its glow
  const flames: Mesh[] = [];

  const flameGeometry = new SphereGeometry(0.014, 8, 6);
  flameGeometry.scale(1, 2.2, 1);
  flameGeometry.translate(0, 0.026, 0);
  const flameMaterial = new MeshBasicMaterial({ color: "#ffd27a" });
  const flameGlow = new SpriteMaterial({ map: glowMap, color: "#ffb050", transparent: true, opacity: 0.5, blending: AdditiveBlending, depthWrite: false });
  props
    .filter(([name]) => name === "CandleCluster")
    .forEach(([, x, y, z, turn = 0]) => {
      const place = new Matrix4().makeRotationY(turn).setPosition(x, y, z);
      meta.candleWicks.forEach(([wx, wy, wz]) => {
        const at = new Vector3(wx, wy, wz).applyMatrix4(place);
        const flame = new Mesh(flameGeometry, flameMaterial);
        flame.position.copy(at);
        const glow = new Sprite(flameGlow);
        glow.scale.set(0.22, 0.22, 1);
        glow.position.copy(at).add(new Vector3(0, 0.03, 0));
        flames.push(flame);
        group.add(flame, glow);
      });
    });

  // The props and the lights, once the models are in
  let lights: ReturnType<typeof buildLights> | null = null;
  const loader = new GLTFLoader();
  void Promise.all(MODELS.map((url) => loader.loadAsync(url)))
    .then(async (files) => {
      const models = new Map<string, Object3D>();
      files.forEach((file) => file.scene.children.forEach((child) => models.set(child.name, child)));
      const placed = new Group();
      props.forEach(([name, x, y, z, turn = 0, scale = 1, dip = 1]) => {
        const model = models.get(name);
        if (!model) return;
        const copy = model.clone();
        copy.position.set(x, y, z);
        copy.rotation.set(0, turn, 0);
        // (the garland stretches along its length only, and hangs as deep as it's asked to)
        if (name === "GarlandSwag") copy.scale.set(scale, dip, 1);
        else copy.scale.setScalar(scale);
        placed.add(copy);
      });
      const part = (name: string) => (models.get(name) as Mesh | undefined)?.geometry;
      const [glass, socket] = [part("BulbGlass"), part("BulbSocket")];
      const strings = glass && socket ? buildLights(bulbs, glass, socket) : null;
      if (strings) placed.add(...strings.meshes);
      // The snow globe's glass and its snow
      const bowl = part("BigGlobeGlass");
      if (bowl) {
        const ball = new Mesh(bowl, globeGlass());
        ball.name = "BigGlobeGlass";
        ball.position.set(...GLOBE);
        ball.renderOrder = 1;
        fallInGlobe(0);
        placed.add(globeFlakes, ball);
      }
      // The paper snowflakes, a draw for each design (lit a little of their own: paper lets light through)
      [0, 1, 2, 3].forEach((design) => {
        const sheet = models.get(`PaperFlake${design}`) as Mesh | undefined;
        const hung = FLAKES.flatMap((flake, i) => (flake[4] === design ? [i] : []));
        if (!sheet) return;
        const paper = sheet.material as MeshStandardMaterial;
        paper.emissive.set("#4a5566");
        const mesh = new InstancedMesh(sheet.geometry, paper, hung.length);
        mesh.name = "PaperFlakes";
        mesh.frustumCulled = false;
        flakes.push({ mesh, hung });
        placed.add(mesh);
      });
      turnFlakes(0);
      placed.add(threads);
      // Out in the fields, in view from the bench: a snowman on a rise in the snow (the same
      // ground as the fields, so it goes with the time of day). He's lifted a little, to stand
      // out from the snow after dark, and isn't lost in the fog
      const rise = models.get("SnowRise") as Mesh | undefined;
      const outside = models.get("SnowmanTopHat") as Mesh | undefined;
      if (rise && outside) {
        const ground = rise.clone();
        ground.material = dressed.ground;
        ground.position.set(...RISE);
        const him = outside.clone();
        const his = (him.material as MeshStandardMaterial).clone();
        his.emissive.set("#7483a6");
        his.emissiveMap = his.map;
        his.fog = false;
        him.material = his;
        him.position.set(RISE[0], RISE[1] + WINTER_META.riseHeight - 0.03, RISE[2]);
        him.rotation.y = 1.7; // (towards the bench)
        him.scale.setScalar(1.9);
        placed.add(ground, him);
      }
      await warm?.(placed);
      // The snow on the signs goes with them when they're tapped and rattle
      Object.entries(dressed.signs).forEach(([name, sign]) => {
        const snow = models.get(name);
        if (snow) sign.add(snow.clone());
      });
      lights = strings;
      group.add(placed);
    })
    .catch((error) => console.error("[station] the Christmas models didn't load", error));

  let flakesTurnedAt = 0;
  group.userData.update = (t: number, reduced: boolean, yaw?: number) => {
    lights?.update(t, reduced);
    const swinging = swingFlakes(t, reduced ? undefined : yaw);
    if (swinging) hangThreads();
    if (!reduced) flakesTurnedAt = t;
    if (swinging || !reduced) turnFlakes(flakesTurnedAt);
    // The candles flicker; the star breathes
    flames.forEach((flame, i) => {
      const flicker = reduced ? 1 : 0.85 + 0.15 * Math.sin(t * 11 + i * 1.7) * Math.sin(t * 7.3 + i);
      flame.scale.set(1, flicker, 1);
    });
    flameGlow.opacity = reduced ? 0.5 : 0.42 + 0.1 * Math.sin(t * 9.1);
    starGlow.material.opacity = 0.4 + 0.08 * Math.sin(t * 1.3);
    if (!reduced) fallInGlobe(t);
  };
  return group;
}
