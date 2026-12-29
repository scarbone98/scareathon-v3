import {
  AdditiveBlending,
  AnimationMixer,
  type AnimationAction,
  type Bone,
  type CanvasTexture,
  Euler,
  Group,
  LoopOnce,
  Mesh,
  MeshBasicMaterial,
  type MeshStandardMaterial,
  type Object3D,
  type PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  Vector3,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { teller, type Spot, type TellerPhase } from "./signal.ts";

// The fortune teller in the flyer stand's right-hand cupboard: she, her table, her ball and her
// candle (art/station/build_teller.py -> public/models/FortuneTeller.glb). Fetched the first
// time you come up to the stand, so the station opens no slower for her. The candle's light is
// baked into her picture and the parlour's, and they're drawn unlit: a lamp of her own would
// have every lit thing in the station compiled again. Code does only what's live: the mist in
// the ball, the flame, and her looking round at you.

const MODEL = "/models/FortuneTeller.glb";
const BALL_R = 0.046; // (as in build_teller.py)

// The mist: dark glass with something turning in it. `stir` 0 to 1 is how hard it's going round,
// `clear` opens the middle for the answer
const ballMaterial = () =>
  new ShaderMaterial({
    uniforms: { time: { value: 0 }, stir: { value: 0 }, clear: { value: 0 } },
    vertexShader: `
      varying vec3 vOut; varying vec3 vView;
      void main() {
        vec4 at = modelViewMatrix * vec4(position, 1.0);
        vOut = normalize(normalMatrix * normalize(position));
        vView = normalize(-at.xyz);
        gl_Position = projectionMatrix * at;
      }`,
    fragmentShader: `
      varying vec3 vOut; varying vec3 vView;
      uniform float time; uniform float stir; uniform float clear;
      float hash(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      float mist(vec2 p) { return noise(p) * 0.55 + noise(p * 2.1 + 7.0) * 0.3 + noise(p * 4.3 + 3.0) * 0.15; }
      void main() {
        vec3 n = normalize(vOut);
        float face = clamp(dot(n, normalize(vView)), 0.0, 1.0);
        float r = sqrt(max(0.0, 1.0 - face * face));
        vec2 q = normalize(n.xy + 1e-5) * r;
        // (wound tighter towards the middle, like water going down a drain)
        float turn = mod(time, 6.2831853) + (1.0 - r) * (1.2 + stir * 3.6);
        q = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * q;
        float m = mist(q * 2.6 + vec2(0.0, mod(time * 0.25, 60.0)));
        float arms = 0.5 + 0.5 * sin(atan(q.y, q.x) * 2.0 + m * 5.0);
        float glow = smoothstep(0.32, 0.85, m * 0.75 + arms * 0.3) * (0.2 + 0.93 * stir);
        glow *= 1.0 - clear * 0.8 * (1.0 - smoothstep(0.45, 0.95, r));
        vec3 colour = vec3(0.012, 0.009, 0.045) + mix(vec3(0.10, 0.07, 0.42), vec3(0.42, 0.75, 0.85), m * m * 1.4) * glow;
        colour += vec3(0.30, 0.22, 0.75) * pow(1.0 - face, 2.6) * (0.35 + stir * 0.6); // its edge
        // (the candle, caught on the glass, and a smaller one through the back of it)
        float spark = pow(max(0.0, dot(n, normalize(vec3(-0.62, 0.34, 0.71)))), 90.0);
        float back = pow(max(0.0, dot(n, normalize(vec3(0.55, -0.42, 0.72)))), 60.0);
        colour += vec3(1.0, 0.72, 0.36) * (spark * 1.1 + back * 0.22);
        gl_FragColor = vec4(colour, 1.0);
        #include <colorspace_fragment>
      }`,
  });

// `glow`: the station's soft round light. `compile`: gets a thing's shaders ready before it's
// shown. The group stands at the middle of the cupboard's floor, at its front
export function buildTeller(glow: CanvasTexture, compile: (thing: Object3D) => Promise<unknown>) {
  const group = new Group();
  group.visible = false;
  // Nothing in there takes taps: they're the page's business (FortuneTeller.tsx)
  const untouched = () => undefined;
  let fetching = false;
  let gone = false;
  let mixer: AnimationMixer | null = null;
  const actions = new Map<string, AnimationAction>();
  let playing: AnimationAction | null = null;
  let ball: Mesh | null = null;
  let flame: Mesh | null = null;
  const mist = ballMaterial();
  const bones = new Map<string, Object3D>();
  const lit: MeshBasicMaterial[] = []; // what the candle lights
  // (soft lights, over whatever they reach into: the table, or her brow, would cut an edge in one)
  const light = (size: number, color: string, opacity: number) => {
    const mesh = new Mesh(new PlaneGeometry(size, size), new MeshBasicMaterial({ map: glow, color, transparent: true, opacity, blending: AdditiveBlending, depthWrite: false, depthTest: false, fog: false }));
    mesh.raycast = untouched;
    return mesh;
  };
  const halo = light(0.3, "#ff9a40", 0.36);
  const eyes: { bone: Object3D; shine: Mesh }[] = [];

  const play = (name: string, over = 0.35) => {
    const next = actions.get(name);
    if (!next || next === playing) return;
    next.reset().play();
    if (playing && over > 0) next.crossFadeFrom(playing, over, false);
    else playing?.stop();
    playing = next;
  };

  const load = () => {
    if (fetching || teller.here) return;
    fetching = true;
    teller.failed = false;
    new GLTFLoader()
      .loadAsync(MODEL)
      .then(async (file) => {
        const flameParts: Mesh[] = [];
        file.scene.traverse((child) => {
          child.raycast = untouched;
          if ((child as Bone).isBone) bones.set(child.name, child);
          const mesh = child as Mesh;
          if (!mesh.isMesh) return;
          mesh.frustumCulled = false;
          if (mesh.name === "Ball") {
            ball = mesh;
            mesh.material = mist;
          } else if (mesh.name === "Flame") {
            flameParts.push(mesh);
            mesh.material = new MeshBasicMaterial({ color: "#ffd98a", fog: false });
          } else {
            const material = new MeshBasicMaterial({ map: (mesh.material as MeshStandardMaterial).map, fog: false });
            mesh.material = material;
            lit.push(material);
          }
        });
        flame = flameParts[0] ?? null;
        if (!ball || !flame || !["head", "eye_L", "eye_R", "paper"].every((name) => bones.has(name))) throw new Error("part of her is missing");
        halo.position.y = 0.012;
        flame.add(halo);
        ["eye_L", "eye_R"].forEach((name) => {
          const shine = light(0.055, "#b8ff50", 0.25);
          shine.renderOrder = 2;
          group.add(shine);
          eyes.push({ bone: bones.get(name)!, shine });
        });
        mixer = new AnimationMixer(file.scene);
        file.animations.forEach((clip) => {
          const action = mixer!.clipAction(clip);
          if (clip.name === "Wake" || clip.name === "Slide") {
            action.setLoop(LoopOnce, 1);
            action.clampWhenFinished = true;
          }
          actions.set(clip.name, action);
        });
        play("Sleep", 0);
        group.add(file.scene);
        // (her few little shaders ready before she's shown, so the door doesn't stick as it opens)
        await compile(group).catch(() => undefined);
        if (!gone) teller.here = true;
      })
      .catch((error) => {
        console.error("[station] the fortune teller didn't load", error);
        teller.failed = !gone;
        fetching = false; // (fetched again the next time the cupboard's opened)
      });
  };

  const point = new Vector3();
  const edge = new Vector3();
  // Where a thing `size` across, there, is on the page
  const spot = (at: Vector3, size: number, camera: PerspectiveCamera, width: number, height: number): Spot => {
    edge.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(size).add(at).project(camera);
    at.project(camera);
    const x = ((at.x + 1) / 2) * width;
    return { x, y: ((1 - at.y) / 2) * height, r: Math.abs(((edge.x + 1) / 2) * width - x) };
  };

  let shown: TellerPhase = "shut";
  let last = 0;
  let spin = 0;
  const nod = new Quaternion();
  const tilt = new Euler();
  const looking = { yaw: 0, pitch: 0 };
  // Each frame. `ajar`: how far open the door is. `lean`: how far the pointer is off the middle
  const update = (t: number, reduced: boolean, ajar: number, lean: { yaw: number; pitch: number }, camera: PerspectiveCamera, width: number, height: number) => {
    const dt = Math.min(Math.max(t - last, 0), 0.1);
    last = t;
    group.visible = teller.here && ajar > 0;
    if (!group.visible || !mixer || !ball || !flame) {
      teller.ball = teller.card = null;
      return;
    }
    const phase = teller.phase;
    if (phase !== shown) {
      if (phase === "shut") play("Sleep", 0.3);
      else if (phase === "waking") play("Wake", 0.15);
      else if (phase === "ready") play("Idle", 0.45);
      else if (phase === "gazing") play("Gaze", 0.6);
      else if (phase === "dealing") play("Slide", 0.4);
      shown = phase;
    }
    if (reduced && playing) {
      // (she takes up each pose, and keeps still in it)
      actions.forEach((action) => action !== playing && action.stop());
      const clip = playing.getClip();
      playing.stopFading().setEffectiveWeight(1);
      playing.time = clip.name === "Wake" || clip.name === "Slide" ? clip.duration : 0;
      mixer.update(0);
    } else mixer.update(dt);
    // Her fortune's on the table only while she's dealing it: after that it's in your hand
    const paper = bones.get("paper")!;
    if (phase !== "dealing") paper.scale.setScalar(0.0001);

    // She looks at whatever's moving, or whoever's in front of her
    const attentive = phase === "ready" || phase === "served" || phase === "dealing";
    const ease = Math.min(1, dt * 4);
    looking.yaw += ((attentive ? lean.yaw * -5.5 : 0) - looking.yaw) * ease;
    looking.pitch += ((attentive ? lean.pitch * -4 : 0) - looking.pitch) * ease;
    bones.get("head")!.quaternion.premultiply(nod.setFromEuler(tilt.set(looking.pitch, looking.yaw, 0)));

    // The candle: lazy, and guttering while the ball's turning
    const breath = reduced ? 0 : Math.sin(t * 7.3) * 0.3 + Math.sin(t * 11.9 + 1) * 0.25 + Math.sin(t * 2.1) * 0.45;
    const gust = !reduced && phase === "gazing" ? 0.5 + 0.5 * Math.sin(t * 9) : 0;
    const bright = 1 + breath * 0.045 - gust * 0.14;
    lit.forEach((material) => material.color.setScalar(bright));
    flame.scale.set(1 - breath * 0.06, 1 + breath * 0.12 - gust * 0.3, 1);
    flame.rotation.z = reduced ? 0 : Math.sin(t * 1.7) * 0.05 + gust * 0.25;
    (halo.material as MeshBasicMaterial).opacity = 0.36 * bright;

    // The mist
    const { stir, clear, time } = mist.uniforms;
    const stirred = phase === "gazing" ? 1 : phase === "telling" ? 0.8 : 0;
    stir.value += (stirred - stir.value) * Math.min(1, dt * (stirred ? 2.6 : 1.6));
    clear.value += ((phase === "telling" ? 1 : 0) - clear.value) * Math.min(1, dt * 5);
    if (!reduced) spin += dt * (0.22 + stir.value * (phase === "telling" ? 0.9 : 3.2));
    time.value = spin;

    group.updateWorldMatrix(true, true);
    eyes.forEach(({ bone, shine }) => {
      group.worldToLocal(bone.getWorldPosition(point));
      shine.position.set(point.x, point.y, point.z + 0.008);
      shine.scale.setScalar(Math.max(0.0001, Math.min(1, bone.scale.y)));
    });
    camera.updateMatrixWorld();
    teller.ball = spot(ball.getWorldPosition(point), BALL_R, camera, width, height);
    teller.card = spot(paper.getWorldPosition(point), 0.026, camera, width, height);
  };

  // Where to stand: `close`, over the ball; otherwise with the whole parlour in front of you
  // (a phone holds it in the upper part of the screen, over the question)
  const pose = (close: boolean, camera: PerspectiveCamera) => {
    const tall = Math.tan(((camera.fov * Math.PI) / 180) / 2);
    const wide = tall * camera.aspect;
    const phone = camera.aspect < 0.8;
    const origin = group.getWorldPosition(new Vector3());
    const down = close ? 0.16 : 0.2;
    const [y, z] = close ? [0.226, -0.112] : [0.262, 0];
    const away = close ? Math.max(0.082 / wide, (phone ? 0.1 : 0.128) / tall) : Math.max(0.232 / wide, 0.31 / tall);
    // (how far above the middle of the screen it's held, in half-heights)
    const lift = close ? (phone ? 0.14 : -0.2) : phone ? 0.19 : 0.1;
    return {
      x: origin.x,
      y: origin.y + y + Math.sin(down) * away,
      z: origin.z + z + Math.cos(down) * away,
      yaw: 0,
      pitch: -down - Math.atan(lift * tall),
    };
  };

  // (the station's put away: whatever of her is still on its way isn't wanted)
  const dispose = () => {
    gone = true;
    teller.here = teller.failed = false;
    teller.ball = teller.card = null;
    teller.set("shut");
  };

  return { group, load, update, pose, dispose };
}
