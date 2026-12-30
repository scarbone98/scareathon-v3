import {
  AdditiveBlending,
  AnimationMixer,
  type AnimationAction,
  type Bone,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  Euler,
  Group,
  LoopOnce,
  Mesh,
  MeshBasicMaterial,
  type MeshStandardMaterial,
  type Object3D,
  type PerspectiveCamera,
  PlaneGeometry,
  Points,
  PointsMaterial,
  Quaternion,
  ShaderMaterial,
  SRGBColorSpace,
  type Texture,
  Vector3,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { createHands } from "./hands.ts";
import { flashAt, teller, TELLER_MS, type TellerPhase } from "./signal.ts";

// The fortune teller in the flyer stand's right-hand cupboard: she, her table, her ball and her
// candle (art/station/build_teller.py -> public/models/FortuneTeller.glb). Fetched the first
// time you come up to the stand, so the station opens no slower for her. The light's baked, the
// candle's into one picture and the ball's into another, and they're drawn unlit: a lamp of her own
// would have every lit thing in the station compiled again. Her moves, hand signs and all, are clips
// keyed in Blender; code does only what's live: how far the charge has got, the mist, the flame, the
// two lights' strengths, the motes, and her looking round at you.

const MODEL = "/models/FortuneTeller.glb";
const BALL_R = 0.054; // (as in build_teller.py)
const BALL_Z = 0.193;
const BALL_Y = 0.108;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
// (as far as a thing moving at `rate` gets in dt, however long the frame)
const toward = (from: number, to: number, rate: number, dt: number) => from + (to - from) * (1 - Math.exp(-rate * dt));

// The mist: dark glass with something turning in it. `stir` 0 to 1 is how hard it's going round,
// `clear` opens the middle for the words, `burn` is how bright its edge is, `flash` whitens the lot
const ballMaterial = () =>
  new ShaderMaterial({
    uniforms: { time: { value: 0 }, stir: { value: 0 }, clear: { value: 0 }, burn: { value: 0 }, flash: { value: 0 } },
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
      uniform float time; uniform float stir; uniform float clear; uniform float burn; uniform float flash;
      float hash(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      float mist(vec2 p) { return noise(p) * 0.55 + noise(p * 2.1 + 7.0) * 0.3 + noise(p * 4.3 + 3.0) * 0.15; }
      void main() {
        vec3 n = normalize(vOut);
        vec3 v = normalize(vView);
        float face = clamp(dot(n, v), 0.0, 1.0);
        float r = sqrt(max(0.0, 1.0 - face * face));
        vec2 q = (n - v * face).xy; // (round the middle of it as you see it)
        // (wound tighter towards the middle, like water going down a drain)
        float turn = mod(time, 6.2831853) + (1.0 - r) * (1.2 + stir * 3.6);
        q = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * q;
        float m = mist(q * 2.6 + vec2(0.0, mod(time * 0.25, 60.0)));
        float arms = 0.5 + 0.5 * sin(atan(q.y, q.x) * 2.0 + m * 5.0);
        float glow = smoothstep(0.30, 0.85, m * 0.75 + arms * 0.3) * (0.42 + 1.05 * stir);
        glow *= 1.0 - clear * 0.88 * (1.0 - smoothstep(0.72, 1.0, r));
        vec3 colour = vec3(0.022, 0.012, 0.075) + mix(vec3(0.24, 0.10, 0.72), vec3(0.52, 0.72, 1.0), m * m * 1.4) * glow;
        colour += vec3(1.0, 0.45, 0.75) * smoothstep(0.55, 0.9, m) * glow * 0.35; // a blush in the thick of it
        colour += vec3(0.42, 0.30, 1.0) * pow(1.0 - face, 2.4) * (0.45 + burn); // its edge
        colour += vec3(0.75, 0.70, 1.0) * exp(-r * r * 5.0) * stir * stir * 0.7 * (1.0 - clear); // its heart
        // (the candle, caught on the glass, and a smaller one through the back of it)
        float spark = pow(max(0.0, dot(n, normalize(vec3(0.60, 0.42, 0.68)))), 90.0);
        float back = pow(max(0.0, dot(n, normalize(vec3(-0.55, -0.42, 0.72)))), 60.0);
        colour += vec3(1.0, 0.76, 0.42) * (spark * 1.0 + back * 0.2) * (1.0 - clear * 0.5);
        gl_FragColor = vec4(mix(colour, vec3(1.0, 0.97, 1.0), flash), 1.0);
        #include <colorspace_fragment>
      }`,
  });

const picture = (size: number, draw: (ctx: CanvasRenderingContext2D, size: number) => void) => {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  draw(canvas.getContext("2d")!, size);
  return new CanvasTexture(canvas);
};
// A mote: a small star with a soft middle
const moteTexture = () =>
  picture(64, (ctx, s) => {
    const c = s / 2;
    const soft = ctx.createRadialGradient(c, c, 0, c, c, c * 0.6);
    soft.addColorStop(0, "rgba(255,255,255,1)");
    soft.addColorStop(0.3, "rgba(200,190,255,0.5)");
    soft.addColorStop(1, "rgba(150,130,255,0)");
    ctx.fillStyle = soft;
    ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = "#ffffff";
    ctx.beginPath();
    for (let i = 0; i < 8; i += 1) {
      const a = (i / 8) * Math.PI * 2;
      const r = i % 2 ? c * 0.16 : c * 0.95;
      ctx.lineTo(c + Math.sin(a) * r, c - Math.cos(a) * r);
    }
    ctx.fill();
  });
// An eye: a light in the dark, soft at its edge
const eyeTexture = () => {
  const texture = picture(128, (ctx, s) => {
    const c = s / 2;
    const g = ctx.createRadialGradient(c, c, 0, c, c, c);
    g.addColorStop(0, "rgba(244,253,255,1)");
    g.addColorStop(0.42, "rgba(206,243,255,1)");
    g.addColorStop(0.6, "rgba(140,214,255,0.92)");
    g.addColorStop(0.76, "rgba(84,164,255,0.36)");
    g.addColorStop(1, "rgba(60,120,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  });
  texture.colorSpace = SRGBColorSpace;
  return texture;
};
// The ring of light that goes out from the ball
const ringTexture = () =>
  picture(256, (ctx, s) => {
    const c = s / 2;
    const g = ctx.createRadialGradient(c, c, c * 0.6, c, c, c);
    g.addColorStop(0, "rgba(140,110,255,0)");
    g.addColorStop(0.7, "rgba(190,175,255,0.55)");
    g.addColorStop(0.84, "rgba(255,255,255,1)");
    g.addColorStop(1, "rgba(160,140,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  });

// How a ball looks whose edge is `sine` off its middle (the sine of the angle), `off` radians from where
// the eye's pointed: where its middle comes, and half its breadth and height, on a page one away
const roundOf = (sine: number, off: number) => {
  const s = Math.min(0.98, sine);
  const room = Math.max(0.02, Math.cos(off) ** 2 - s * s);
  return { middle: (Math.sin(off) * Math.cos(off)) / room, broad: s / Math.sqrt(room), tall: (s * Math.sqrt(1 - s * s)) / room };
};

const MOTES = 72;
const MIDDLE = new Vector3(0, BALL_Z, -BALL_Y);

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
  let playing: AnimationAction | null = null; // (the rest of her: her hands are apart, see hands.ts)
  let hands: ReturnType<typeof createHands> | null = null;
  let ball: Mesh | null = null;
  let flame: Mesh | null = null;
  const mist = ballMaterial();
  const bones = new Map<string, Object3D>();
  const lit: MeshBasicMaterial[] = []; // what the candle lights
  const charged: Texture[] = []; // ...and what the ball does, a picture to each
  const ballLight = { value: 0 }; // how strongly
  const eyeLight = new MeshBasicMaterial({ color: "#ffffff", map: eyeTexture(), transparent: true, depthWrite: false, fog: false });
  const gauze = new MeshBasicMaterial({ color: "#8a78a8", transparent: true, depthWrite: false, fog: false });
  // (soft lights, over whatever they reach into: the table, or her brow, would cut an edge in one)
  const light = (size: number, color: string, opacity: number, order: number, map: Texture = glow) => {
    const mesh = new Mesh(new PlaneGeometry(size, size), new MeshBasicMaterial({ map, color, transparent: true, opacity, blending: AdditiveBlending, depthWrite: false, depthTest: false, fog: false }));
    mesh.raycast = untouched;
    mesh.renderOrder = order;
    return mesh;
  };
  const strength = (mesh: Mesh, opacity: number) => {
    (mesh.material as MeshBasicMaterial).opacity = opacity;
    mesh.visible = opacity > 0.004;
  };
  const halo = light(0.32, "#ff9a40", 0.36, 1);
  const aura = light(0.5, "#8a6cff", 0, 4); // round the ball
  const ring = light(1, "#cfc4ff", 0, 5, ringTexture());
  const eyes: { bone: Object3D; shine: Mesh; bloom: Mesh }[] = [];

  // The motes: one pool, drawn in to the ball while it's charging and thrown out when it lets go
  const motes = Array.from({ length: MOTES }, () => ({ at: new Vector3(), going: new Vector3(), age: 1, life: 1, inward: false }));
  const dust = new BufferGeometry();
  dust.setAttribute("position", new BufferAttribute(new Float32Array(MOTES * 3), 3));
  dust.setAttribute("color", new BufferAttribute(new Float32Array(MOTES * 3), 3));
  const cloud = new Points(dust, new PointsMaterial({ map: moteTexture(), size: 0.017, sizeAttenuation: true, vertexColors: true, transparent: true, blending: AdditiveBlending, depthWrite: false, depthTest: false, fog: false }));
  cloud.frustumCulled = false;
  cloud.renderOrder = 6;
  cloud.raycast = untouched;
  let nextMote = 0;
  let owed = 0;
  const mote = (inward: boolean) => {
    const one = motes[nextMote];
    nextMote = (nextMote + 1) % MOTES;
    const a = Math.random() * Math.PI * 2;
    one.inward = inward;
    one.age = 0;
    if (inward) {
      const far = 0.11 + Math.random() * 0.09;
      one.at.set(MIDDLE.x + Math.cos(a) * far, Math.max(0.13, MIDDLE.y + Math.sin(a) * far), MIDDLE.z + 0.02 + Math.random() * 0.05);
      one.life = 0.55 + Math.random() * 0.35;
      one.going.copy(one.at); // (where it set out from)
    } else {
      const speed = 0.16 + Math.random() * 0.34;
      one.going.set(Math.cos(a) * speed, Math.sin(a) * speed + 0.07, 0.02 + Math.random() * 0.10);
      one.at.set(MIDDLE.x + Math.cos(a) * BALL_R * 0.8, MIDDLE.y + Math.sin(a) * BALL_R * 0.8, MIDDLE.z + 0.045);
      one.life = 0.7 + Math.random() * 0.7;
    }
  };
  const moteColour = new Color();
  const moveMotes = (dt: number) => {
    const position = dust.getAttribute("position") as BufferAttribute;
    const colour = dust.getAttribute("color") as BufferAttribute;
    let any = false;
    motes.forEach((one, i) => {
      if (one.age < one.life) one.age += dt;
      const k = clamp01(one.age / one.life);
      if (k < 1) any = true;
      if (one.inward) {
        // (round as it goes in, and quicker the nearer it gets)
        const e = k * k;
        const a = e * 1.5;
        const [dx, dy] = [(one.going.x - MIDDLE.x) * (1 - e), (one.going.y - MIDDLE.y) * (1 - e)];
        one.at.set(MIDDLE.x + dx * Math.cos(a) - dy * Math.sin(a), MIDDLE.y + dx * Math.sin(a) + dy * Math.cos(a), one.going.z);
        moteColour.setRGB(0.75, 0.72, 1).multiplyScalar(k < 1 ? Math.sin(Math.min(1, k * 1.15) * Math.PI) : 0);
      } else {
        one.going.multiplyScalar(Math.exp(-2.2 * dt));
        one.going.y -= 0.12 * dt;
        one.at.addScaledVector(one.going, dt);
        moteColour.setRGB(1, i % 3 ? 0.9 : 0.72, i % 3 ? 1 : 0.6).multiplyScalar(k < 1 ? (1 - k) ** 1.3 : 0);
      }
      position.setXYZ(i, one.at.x, one.at.y, one.at.z);
      colour.setXYZ(i, moteColour.r, moteColour.g, moteColour.b);
    });
    cloud.visible = any;
    if (any) position.needsUpdate = colour.needsUpdate = true;
  };

  const play = (name: string, over = 0.35) => {
    const next = actions.get(name);
    if (!next || next === playing) return;
    next.reset().play();
    next.paused = name === "Charge"; // (wound on by hand)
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
        const found = new Map<string, Mesh>();
        file.scene.traverse((child) => {
          child.raycast = untouched;
          if ((child as Bone).isBone) bones.set(child.name, child);
          const mesh = child as Mesh;
          if (!mesh.isMesh) return;
          mesh.frustumCulled = false;
          found.set(mesh.name, mesh);
        });
        const [eyeMesh, veil] = [found.get("Eyes"), found.get("Veil")];
        ball = found.get("Ball") ?? null;
        flame = found.get("Flame") ?? null;
        if (!ball || !flame || !eyeMesh || !veil || !["head", "eye_L", "eye_R"].every((name) => bones.has(name))) throw new Error("part of her is missing");
        ball.material = mist;
        flame.material = new MeshBasicMaterial({ color: "#ffe09a", fog: false });
        eyeMesh.material = eyeLight;
        eyeMesh.renderOrder = 1;
        // (her veil's picture is how thick it is. It goes on after everything solid, and after the
        // glow of her eyes, so it's always over them; and the ball, in front, still hides it)
        gauze.alphaMap = (veil.material as MeshStandardMaterial).map;
        veil.material = gauze;
        veil.renderOrder = 3;
        ["Parlour", "Teller"].forEach((name) => {
          const mesh = found.get(name)!;
          const { map, emissiveMap } = mesh.material as MeshStandardMaterial;
          const material = new MeshBasicMaterial({ map, fog: false });
          if (emissiveMap) charged.push(emissiveMap);
          material.onBeforeCompile = (shader) => {
            shader.uniforms.charged = { value: emissiveMap };
            shader.uniforms.ballLight = ballLight;
            shader.fragmentShader = shader.fragmentShader
              .replace("void main() {", "uniform sampler2D charged; uniform float ballLight;\nvoid main() {")
              .replace("#include <map_fragment>", "#include <map_fragment>\n  diffuseColor.rgb += texture2D(charged, vMapUv).rgb * ballLight;");
          };
          material.customProgramCacheKey = () => "fortune-charged";
          mesh.material = material;
          lit.push(material);
        });
        halo.position.y = 0.014;
        flame.add(halo);
        [aura, ring].forEach((mesh) => mesh.position.copy(MIDDLE));
        aura.position.z += 0.03;
        ring.position.z += 0.05;
        group.add(aura, ring, cloud);
        ["eye_L", "eye_R"].forEach((name) => {
          const shine = light(0.13, "#6fb4ff", 0.3, 2);
          const bloom = light(0.085, "#8cc8ff", 0.2, 3.5); // (and what of it gets out through the veil)
          group.add(shine, bloom);
          eyes.push({ bone: bones.get(name)!, shine, bloom });
        });
        mixer = new AnimationMixer(file.scene);
        file.animations.forEach((clip) => {
          const action = mixer!.clipAction(clip);
          if (["Wake", "Charge", "Release"].includes(clip.name)) {
            action.setLoop(LoopOnce, 1);
            action.clampWhenFinished = true;
          }
          actions.set(clip.name, action);
        });
        hands = createHands(actions);
        hands.still("ArmsRest");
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

  let shown: TellerPhase = "shut";
  let last = 0;
  let spin = 0;
  let near = 0; // how far in to the ball the camera is, 0 to 1
  const point = new Vector3();
  const nod = new Quaternion();
  const tilt = new Euler();
  const looking = { yaw: 0, pitch: 0 };
  const tellingFor = () => (performance.now() - teller.since) / 1000;
  // Each frame. `ajar`: how far open the door is. `lean`: how far the pointer is off the middle
  const update = (t: number, reduced: boolean, ajar: number, lean: { yaw: number; pitch: number }, camera: PerspectiveCamera, width: number, height: number) => {
    const dt = Math.min(Math.max(t - last, 0), 0.1);
    last = t;
    group.visible = teller.here && ajar > 0;
    if (!group.visible || !mixer || !hands || !ball || !flame) {
      teller.ball = null;
      teller.charge = 0;
      return;
    }

    // The charge winds up while the ball's held, and runs down again if it's let go of
    if (teller.phase === "charging") {
      teller.charge = Math.min(1, teller.charge + (dt * 1000) / TELLER_MS.charge);
      if (teller.charge >= 1) {
        teller.set("brimming");
        teller.onFull?.();
      }
    } else if (teller.phase !== "brimming") teller.charge = Math.max(0, teller.charge - dt / (teller.phase === "telling" ? 0.25 : 0.9));
    const phase = teller.phase;
    const c = teller.charge;
    const since = phase === "telling" ? tellingFor() : 99; // (since it let go)

    if (phase !== shown) {
      if (phase === "shut") {
        play("Sleep", 0.3);
        hands.rest();
      } else if (phase === "waking") {
        play("Wake", 0.15);
        hands.wake();
      } else if (phase === "ready") {
        play("Idle", 0.55);
        if (shown === "charging" || shown === "brimming") hands.lower();
        else if (shown === "telling") hands.rest(0.45);
      } else if (phase === "charging") {
        play("Charge", 0.2);
        hands.conjure(((1 - c) * TELLER_MS.charge) / 1000);
      } else if (phase === "telling") {
        play("Release", 0.05);
        hands.fling();
        if (!reduced) for (let i = 0; i < 46; i += 1) mote(false);
      }
      shown = phase;
    }
    if (phase === "telling" && since > 1.4) play("Tell", 0.3);
    const charging = actions.get("Charge");
    if (charging && playing === charging) charging.time = c * charging.getClip().duration;
    if (reduced && playing) {
      // (she takes up each pose, and keeps still in it; while it's charging, how she sits)
      const still = playing === charging ? actions.get("Idle")! : playing;
      hands.still(phase === "telling" ? "ArmsTold" : "ArmsRest");
      actions.forEach((action, name) => action !== still && !name.startsWith("Arms") && action.stop());
      if (!still.isRunning()) still.play();
      const clip = still.getClip();
      still.stopFading().setEffectiveWeight(1);
      still.time = ["Wake", "Release"].includes(clip.name) ? clip.duration - 0.001 : 0;
      mixer.update(0);
    } else {
      if (phase === "ready") hands.wait(dt);
      hands.update(dt);
      mixer.update(dt);
    }

    // She looks at whatever's moving, or whoever's in front of her
    const ease = Math.min(1, dt * 4);
    looking.yaw += ((phase === "ready" ? lean.yaw * -4.5 : 0) - looking.yaw) * ease;
    looking.pitch += ((phase === "ready" ? lean.pitch * -3 : 0) - looking.pitch) * ease;
    // (a small tip of the head at you as she speaks, and her eyes brighten with it)
    const speaking = teller.spoke ? (performance.now() - teller.spoke) / 1000 : 9;
    const tip = reduced || speaking > 1.4 ? 0 : Math.sin((speaking / 1.4) * Math.PI) ** 2;
    // (and as it charges, a tremble)
    const shaking = reduced ? 0 : c * c * 0.008;
    bones.get("head")!.quaternion.premultiply(nod.setFromEuler(tilt.set(looking.pitch + tip * 0.05 + Math.sin(t * 61) * shaking, looking.yaw, tip * 0.07 + Math.sin(t * 47) * shaking)));

    // The flash: one soft pulse, up in a moment and gone in half a second (none, if nothing's to move)
    const flash = reduced ? 0 : flashAt(since);
    // (the words are read by what's left of the ball's light)
    const told = phase === "telling" ? clamp01(since / 0.6) : 0;

    // The candle: lazy; drawn in to the ball and guttering as it fills; all but out when it goes; and back
    const blown = reduced ? 1 : phase === "telling" ? clamp01((since - 0.55) / 0.9) : 1;
    const breath = reduced ? 0 : Math.sin(t * 7.3) * 0.3 + Math.sin(t * 11.9 + 1) * 0.25 + Math.sin(t * 2.1) * 0.45;
    const gutter = reduced ? 0 : c * (0.5 + 0.5 * Math.sin(t * 13) * Math.sin(t * 7.7));
    const wick = (0.12 + 0.88 * blown) * (1 - gutter * 0.4);
    flame.scale.set((1 - breath * 0.06) * (0.5 + 0.5 * wick), Math.max(0.1, (1 + breath * 0.12) * wick), 1);
    flame.rotation.z = reduced ? 0 : Math.sin(t * 1.7) * 0.05 + c * 0.75 + gutter * 0.2;
    strength(halo, 0.36 * (1 + breath * 0.05) * wick);
    // The room goes dim round the ball as it fills, and stays a little dim while it's read
    const room = 1.16 * (1 + breath * 0.04) * (0.35 + 0.65 * wick) * (1 - 0.5 * c) * (1 - 0.22 * told);
    lit.forEach((material) => material.color.setScalar(room));
    ballLight.value = 0.05 + 1.05 * c ** 1.6 * (reduced ? 0.6 : 1) + 1.5 * flash + 0.28 * told * (1 - 0.5 * flash);
    strength(aura, 0.10 + 0.42 * c + 0.55 * flash + 0.12 * told);
    aura.scale.setScalar(0.62 + 0.4 * c + 1.5 * flash);
    const out = reduced ? 1 : clamp01(since / 0.6);
    strength(ring, out < 1 ? (1 - out) ** 1.5 : 0);
    ring.scale.setScalar(0.08 + 0.85 * (1 - (1 - out) ** 2.2));

    // Her eyes, brighter with it; and her veil catches the light
    const bright = 0.9 + 0.35 * c + 0.4 * flash + 0.2 * tip;
    eyeLight.color.setScalar(bright);
    gauze.color.setRGB(0.29 + 0.12 * c + 0.4 * flash, 0.215 + 0.1 * c + 0.36 * flash, 0.44 + 0.26 * c + 0.5 * flash);

    // The motes
    if (!reduced && phase === "charging" && c > 0.06) {
      owed += dt * (8 + 44 * c);
      for (; owed >= 1; owed -= 1) mote(true);
    }
    moveMotes(dt);

    // The mist
    const u = mist.uniforms;
    const stirred = Math.max(c, phase === "telling" ? 0.3 : 0);
    u.stir.value = stirred > u.stir.value ? stirred : toward(u.stir.value, stirred, 2.4, dt);
    u.clear.value = toward(u.clear.value, phase === "telling" && since > 0.12 ? 1 : 0, 7, dt);
    u.burn.value = toward(u.burn.value, phase === "telling" ? 0.2 + teller.sure * 1.3 : c * 0.9, 6, dt);
    u.flash.value = Math.max(flash * 0.95, c > 0.9 && !reduced ? (c - 0.9) * 3.5 : 0);
    if (!reduced) spin += dt * (0.25 + 6.5 * c * c + (phase === "telling" ? 0.35 : 0));
    u.time.value = spin;

    group.updateWorldMatrix(true, true);
    eyes.forEach(({ bone, shine, bloom }) => {
      group.worldToLocal(bone.getWorldPosition(point));
      shine.position.set(point.x, point.y, point.z + 0.006);
      strength(shine, 0.30 + 0.45 * c + 0.3 * flash);
      const open = Math.max(0.0001, Math.min(1.25, bone.scale.y));
      shine.scale.setScalar(open * (0.8 + 0.5 * c));
      bloom.position.set(point.x, point.y, point.z + 0.03);
      strength(bloom, 0.17 + 0.2 * c + 0.2 * flash + 0.14 * tip);
      bloom.scale.setScalar(open * (0.9 + 0.4 * c));
    });
    camera.updateMatrixWorld();
    ball.getWorldPosition(point);
    const away = point.distanceTo(camera.position);
    // (a ball off the middle of the view is seen as an egg: a little longer than it's broad, and its
    // middle a little further out than its middle is)
    const below = Math.atan2(camera.position.y - point.y, camera.position.z - point.z);
    const seen = roundOf(BALL_R / away, below);
    const scale = height / 2 / Math.tan(((camera.fov * Math.PI) / 180) / 2);
    point.project(camera);
    teller.ball = { x: ((point.x + 1) / 2) * width, y: ((1 - point.y) / 2) * height + (seen.middle - Math.tan(below)) * scale, r: seen.broad * scale, tall: seen.tall * scale, away: away / BALL_R };
    teller.lean = { x: lean.yaw * 5, y: lean.pitch * 4 };
    ball.visible = !teller.fine;
  };

  // Where to stand: square on to her, level with her, as near as leaves her, and the whole of the
  // ball, in the part of the page that's free. `near` 0: her and the ball; 1: right up to the ball,
  // with her eyes over it. The picture's moved up the page by `shift` pixels, not by looking down
  type Stand = { height: number; away: number; shift: number; r: number };
  const stands = new Map<string, [Stand, Stand]>();
  const standsFor = (camera: PerspectiveCamera, width: number, height: number) => {
    const { top: from, bottom: to } = teller.room ?? { top: 0, bottom: height };
    const key = [width, height, Math.round(from), Math.round(to), camera.fov].join();
    const known = stands.get(key);
    if (known) return known;
    const tall = Math.tan(((camera.fov * Math.PI) / 180) / 2);
    const wide = (tall * width) / height;
    const solve = (close: boolean): Stand => {
      const top = from + 8;
      const bottom = to - (close ? (teller.room ? 8 : 74) : teller.room ? 80 : 132); // (the slip, or the button, is under it)
      const free = Math.max(bottom - top, 60) / (height / 2);
      const eye = close ? 0.222 : 0.285;
      const small = to - from < 520; // (a phone on its side: the ball matters more than her)
      let best: Stand | null = null;
      for (let away = 0; away < 2.5 && !best; away += 0.004) {
        const d = BALL_Y + away;
        if (d < BALL_R * 1.7) continue;
        const half = Math.tan(Math.asin(BALL_R / d));
        const above = close ? (small ? half / tall - (eye - BALL_Z) / d / tall : (0.418 - eye) / ((0.19 + away) * tall)) : (0.522 - eye) / ((0.25 + away) * tall);
        const below = close ? ((eye - BALL_Z) / d + half * 1.03) / tall : (eye - 0.121) / ((0.07 + away) * tall);
        const fits = above + below <= free && (close ? half / wide <= 0.93 : 0.15 / ((0.25 + away) * wide) <= 0.97 && 0.118 / ((0.1 + away) * wide) <= 1.12);
        if (!fits) continue;
        const middle = 1 - (top + bottom) / height;
        best = { height: eye, away, shift: ((middle - (above - below) / 2) * height) / 2, r: ((roundOf(BALL_R / Math.hypot(d, eye - BALL_Z), Math.atan2(eye - BALL_Z, d)).broad / tall) * height) / 2 };
      }
      return best ?? { height: eye, away: 0.5, shift: 0, r: 60 };
    };
    const both: [Stand, Stand] = [solve(false), solve(true)];
    stands.clear();
    stands.set(key, both);
    return both;
  };
  const pose = (camera: PerspectiveCamera, width: number, height: number) => {
    const [far, close] = standsFor(camera, width, height);
    teller.near = close.r;
    const origin = group.getWorldPosition(new Vector3());
    const mix = (a: number, b: number) => a + (b - a) * near;
    return { x: origin.x, y: origin.y + mix(far.height, close.height), z: origin.z + mix(far.away, close.away), yaw: 0, pitch: 0, shift: mix(far.shift, close.shift) };
  };
  // (creeps in as the ball fills, and all the way once it's told)
  const approach = (dt: number, reduced: boolean) => {
    // (not so far that her hands are off the sides of a phone)
    const want = teller.phase === "telling" ? 1 : reduced ? 0 : teller.phase === "charging" || teller.phase === "brimming" || teller.phase === "ready" ? teller.charge ** 1.3 * 0.3 : 0;
    near = reduced ? want : toward(near, want, teller.phase === "telling" ? 6.5 : 4, dt);
    if (teller.phase === "shut") near = 0;
  };
  // (a tremble as it fills, and a kick when it goes: how far the camera's put out by them)
  const jolt = (t: number, reduced: boolean) => {
    if (reduced) return { x: 0, y: 0, z: 0 };
    const c = teller.charge ** 2 * 0.0011;
    const since = teller.phase === "telling" ? tellingFor() : 99;
    const kick = since < 1.5 ? 0.02 * Math.exp(-since * 6) * Math.sin(Math.min(since * 16, Math.PI)) : 0;
    return { x: Math.sin(t * 53) * c, y: Math.sin(t * 67 + 1) * c, z: kick };
  };

  // (the station's put away: whatever of her is still on its way isn't wanted)
  const dispose = () => {
    gone = true;
    teller.here = teller.failed = false;
    teller.ball = null;
    teller.charge = 0;
    teller.set("shut");
    charged.forEach((texture) => texture.dispose());
    gauze.alphaMap?.dispose();
  };

  return { group, load, update, pose, approach, jolt, dispose, hands: () => hands };
}
