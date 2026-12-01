import {
  AdditiveBlending,
  type BufferGeometry,
  Color,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  Vector3,
} from "three";

// The station's Christmas lights: GameCommon's christmas-lights (godot/christmas-lights) brought
// over to three.js. Its C9 bulb (glass and socket: they come in ChristmasWinter.glb), its
// classic colours, its glass that glows from inside and its soft halo. Every bulb on every string
// is one copy in the same three draws, and the graphics card does the blinking: nothing
// is sent to it but the time. Each bulb sinks to an ember and comes back as the next
// colour, its neighbours at other moments, so two thirds of a string are always lit.

// `dir`: which way the bulb points, from its socket to its tip. `at` is the middle of its glass
export type Bulb = { at: Vector3; dir: Vector3; size: number };

// (GameCommon's Palette.CLASSIC, which is written in sRGB)
const CLASSIC = [[1.0, 0.1, 0.06], [1.0, 0.5, 0.04], [0.08, 0.85, 0.16], [0.1, 0.28, 1.0], [1.0, 0.22, 0.55]];
const GLASS_MIDDLE = 0.056; // how far the middle of the glass is from the model's origin (m)
const GLASS_RADIUS = 0.016;

// How bright a bulb is at this moment and what colour. aBulb: a random number 0 to 1, its place
// on the string, its first colour. Neighbours' colours are dealt two apart, and no two
// neighbours are ever more than a colour change apart, so they never match.
const SHINE = /* glsl */ `
  attribute vec3 aBulb;
  uniform float uTime;
  uniform float uSteady;
  uniform vec3 uPalette[5];
  float bulbBeat() {
    return uSteady > 0.5 ? 0.4 : uTime / 2.7 + mod(aBulb.y, 3.0) / 3.0 + aBulb.x * 0.1;
  }
  float bulbShine() {
    float k = fract(bulbBeat());
    return mix(0.07, 1.0, smoothstep(0.0, 0.13, k) * (1.0 - smoothstep(0.7, 0.88, k)));
  }
  vec3 bulbColour() {
    return uPalette[int(mod(aBulb.z + floor(bulbBeat()), 5.0))];
  }
`;

export function buildLights(bulbs: Bulb[], glass: BufferGeometry, socket: BufferGeometry) {
  const uniforms = {
    uTime: { value: 0 },
    uSteady: { value: 0 },
    uPalette: { value: CLASSIC.map(([r, g, b]) => new Color().setRGB(r, g, b, "srgb")) },
  };
  // The middle of the glass as you look at it is hot and pale, its body the full colour, its
  // edge deeper, and the light sinks towards the socket. Gone out, it's plain dark glass
  const glassMaterial = new ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      ${SHINE}
      varying vec3 vTint;
      varying float vLit;
      varying float vUp;
      varying vec3 vNormalEye;
      varying vec3 vEye;
      void main() {
        vTint = bulbColour();
        vLit = bulbShine();
        vUp = clamp((position.y - 0.032) / 0.051, 0.0, 1.0);
        vec4 eye = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        vEye = -eye.xyz;
        vNormalEye = mat3(modelViewMatrix) * mat3(instanceMatrix) * normal;
        gl_Position = projectionMatrix * eye;
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vTint;
      varying float vLit;
      varying float vUp;
      varying vec3 vNormalEye;
      varying vec3 vEye;
      void main() {
        float facing = clamp(dot(normalize(vNormalEye), normalize(vEye)), 0.0, 1.0);
        float body = mix(0.3, 1.0, smoothstep(0.0, 0.42, vUp));
        float heart = pow(facing, 3.0) * smoothstep(0.02, 0.35, vUp);
        vec3 deep = vTint * vTint;
        vec3 glow = mix(deep * 0.55, vTint, smoothstep(0.0, 0.75, facing));
        glow += vTint * heart * 0.8;
        glow = mix(glow, vec3(1.0, 0.97, 0.9), 0.5 * heart * heart);
        gl_FragColor = vec4(glow * body * vLit * 1.35 + vTint * 0.05, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  // A soft haze of its light round each: a card that faces you, added over the picture
  const haloMaterial = new ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      ${SHINE}
      varying vec3 vHaze;
      varying vec2 vAt;
      void main() {
        vHaze = bulbColour() * bulbShine() * 0.5;
        vAt = position.xy;
        float radius = length(instanceMatrix[0].xyz) * ${GLASS_RADIUS.toFixed(3)};
        vec4 middle = modelViewMatrix * instanceMatrix * vec4(0.0, ${GLASS_MIDDLE.toFixed(3)}, 0.0, 1.0);
        middle.xyz -= normalize(middle.xyz) * radius * 1.2;
        gl_Position = projectionMatrix * (middle + vec4(position.xy * radius * 4.2, 0.0, 0.0));
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vHaze;
      varying vec2 vAt;
      void main() {
        float away = length(vAt);
        float soft = max(0.0, exp(-away * away * 4.5) - 0.0111) + 0.35 * exp(-away * away * 40.0);
        gl_FragColor = vec4(vHaze * soft * (1.0 - smoothstep(0.85, 1.0, away)), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const data = new Float32Array(bulbs.length * 3);
  const places = bulbs.map(({ at, dir, size }, i) => {
    data.set([Math.random(), i, (i * 2) % CLASSIC.length], i * 3);
    const turn = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir.clone().normalize());
    return new Matrix4().compose(at.clone().addScaledVector(dir.clone().normalize(), -GLASS_MIDDLE * size), turn, new Vector3(size, size, size));
  });
  // (the glass and the halo read each bulb's numbers; the sockets are all alike)
  const draw = (geometry: BufferGeometry, material: ShaderMaterial | MeshStandardMaterial) => {
    const own = geometry.clone();
    if (material !== socketMaterial) own.setAttribute("aBulb", new InstancedBufferAttribute(data, 3));
    const mesh = new InstancedMesh(own, material, bulbs.length);
    places.forEach((place, i) => mesh.setMatrixAt(i, place));
    mesh.frustumCulled = false; // (they're all round the room)
    return mesh;
  };
  const socketMaterial = new MeshStandardMaterial({ color: "#1d4a2a", roughness: 0.6 });
  const halo = draw(new PlaneGeometry(2, 2), haloMaterial);
  halo.renderOrder = 2;
  halo.name = "BulbHalos";
  const lamps = draw(glass, glassMaterial);
  lamps.name = "Bulbs";
  const sockets = draw(socket, socketMaterial);
  sockets.name = "BulbSockets";
  return {
    meshes: [lamps, sockets, halo],
    update: (t: number, reduced: boolean) => {
      uniforms.uTime.value = t % 2700; // (a whole number of beats and of colours, so it never jumps)
      uniforms.uSteady.value = reduced ? 1 : 0;
    },
  };
}
