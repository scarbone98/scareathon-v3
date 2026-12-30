// The inside of the crystal ball, and the words in it. The station's drawn small and scaled up in hard
// pixels; this isn't: it's a picture of its own, as fine as the screen, laid over the ball where the
// scene has it (FortuneTeller.tsx), since nothing of hers is ever in front of it.
//
// It's a glass sphere looked into: a ray goes in at each point, bent a little as it enters, and steps
// through the fog, which is noise read from a small tiling picture (the usual way of faking a volume
// cheaply: slices of a flat picture, a slice to a depth, blended). What it gathers on the way gives the
// depth: near wisps cross in front of far ones, stars shine through the gaps, and the words, a flat picture
// stood at some depth in it, have fog both behind and before them. The glass goes on last: a bright rim,
// the candle caught on it, a little of the room.

const VERTEX = `
attribute vec2 corner; varying vec2 at;
void main() { at = corner; gl_Position = vec4(corner, 0.0, 1.0); }`;

const fragment = (steps: number) => `
precision highp float;
varying vec2 at;
uniform sampler2D noise; uniform sampler2D words;
uniform float time, spin, stir, told, burn, flash, away, fine;
uniform vec2 lean, title, line; // (how far each has risen, 0 to 1, and how plain it is)
#define STEPS ${steps}
#define LEANT mat2(0.848, -0.530, 0.530, 0.848)
float grain(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  vec2 rg = texture2D(noise, (i.xy + vec2(37.0, 239.0) * i.z + f.xy + 0.5) / 256.0).yx;
  return mix(rg.x, rg.y, f.z);
}
float hash(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
mat2 turn(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
float stars(vec2 p, float size) {
  vec2 cell = floor(p), f = fract(p) - 0.5;
  float h = hash(cell);
  vec2 off = (vec2(h, fract(h * 57.0)) - 0.5) * 0.7;
  float twinkle = 0.6 + 0.4 * sin(time * (1.0 + 3.0 * h) + h * 40.0);
  float l = length(f - off);
  return step(0.62, h) * twinkle * (exp(-l * l * size) + 0.12 * exp(-l * 9.0));
}
// The words as they are at some depth: x, the letters; y, the light round them
vec2 lettering(vec3 enters, vec3 ray, float tn, vec2 how, float which) {
  if (how.y < 0.003) return vec2(0.0);
  float rise = how.x, deep = mix(-0.92, 0.34, rise);
  vec2 q = (enters + ray * ((deep - enters.z) / ray.z)).xy / ((away - 0.34) * tn);
  q /= mix(0.42, 1.0, rise);
  q.y += (1.0 - rise) * 0.42;                                    // (up from below)
  q += vec2(sin(time * 0.61 + which), cos(time * 0.47 + which)) * 0.009;     // (adrift)
  q += (vec2(grain(vec3(q * 3.0, time * 0.5)), grain(vec3(q * 3.0 + 9.0, time * 0.5))) - 0.5) * (0.30 * (1.0 - rise) + 0.006);
  q *= 1.0 + 0.055 * dot(q, q);                                  // (curved, as if on the inside of it)
  vec2 uv = q * 0.5 + 0.5;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return vec2(0.0);
  vec4 sharp = texture2D(words, uv, (1.0 - rise) * 6.0 - 0.6), soft = texture2D(words, uv, 3.8), wide = texture2D(words, uv, 5.2);
  return how.y * (which < 0.5 ? vec2(sharp.r, soft.r * 0.8 + wide.r) : vec2(sharp.g, soft.g * 0.8 + wide.g));
}
void main() {
  float r = length(at);
  float cover = 1.0 - smoothstep(1.0 - fine * 2.0, 1.0, r);
  if (cover <= 0.0) { gl_FragColor = vec4(0.0); return; }
  // In at the front of it, by perspective: \`away\` is how many of its own radii off the eye is
  float s = 1.0 / away, tn = s / sqrt(1.0 - s * s);
  vec3 ray = normalize(vec3(at * tn, -1.0));
  float b = away * ray.z, h = sqrt(max(b * b - away * away + 1.0, 0.0));
  vec3 n = normalize(vec3(0.0, 0.0, away) + ray * (-b - h));
  float facing = clamp(dot(n, -ray), 0.0, 1.0);
  float rim = pow(1.0 - facing, 3.0);
  vec3 into = refract(ray, n, 0.80);
  float through = -2.0 * dot(n, into);

  vec2 big = lettering(n, ray, tn, title, 0.0), small = lettering(n, ray, tn, line, 1.0);
  float letters = min(1.0, big.x + small.x), light = big.y + small.y;
  float stood = mix(-0.92, 0.34, max(title.x * step(0.003, title.y), line.x * step(0.003, line.y)));
  float page = told * (1.0 - smoothstep(0.62, 0.98, r));          // (where there's reading to be done)

  float stride = through / float(STEPS);
  float shake = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  vec3 got = vec3(0.0); float clear = 1.0; bool passed = false;
  mat2 sway = turn(lean.x + sin(time * 0.23) * 0.16), nod = turn(lean.y + cos(time * 0.19) * 0.10);
  for (int i = 0; i < STEPS; i++) {
    float k = (float(i) + shake) / float(STEPS);
    vec3 p = n + into * through * k;
    if (!passed && p.z < stood) {
      passed = true;
      got += clear * (vec3(0.98, 0.95, 1.0) * letters + vec3(0.50, 0.38, 1.0) * light * 0.34 * (1.0 - letters));
      clear *= 1.0 - letters;
    }
    vec3 q = p;
    q.xz = sway * q.xz; q.yz = nod * q.yz;
    // (going round like a galaxy that's leant back a little, wound tighter to the middle)
    q.yz = LEANT * q.yz;
    float mid = length(q.xy);
    q.xy = turn(spin + (1.0 - mid) * (1.5 + 2.4 * stir)) * q.xy;
    float arms = sin(atan(q.y, q.x) * 2.0 + mid * 3.0);
    float a = grain(q * vec3(2.4, 2.4, 3.0) + vec3(0.0, -time * 0.07, 4.0 + time * 0.05));
    float c = grain(q * 5.7 + a * 1.4 + vec3(time * 0.05, 7.0, 0.0));
    float thick = smoothstep(0.47, 0.84, a * 0.62 + c * 0.40 + arms * (0.05 + 0.09 * stir) - 0.10 * abs(q.z));
    // (thin before the words, so they're always easily read; dark behind them)
    thick *= p.z > stood ? 1.0 - 0.80 * page : 1.0 - 0.25 * page;
    float gone = 1.0 - exp(-thick * stride * 6.5);
    vec3 tint = mix(vec3(0.10, 0.24, 0.98), vec3(0.54, 0.22, 0.98), smoothstep(0.30, 0.64, a));
    tint = mix(tint, vec3(1.00, 0.36, 0.78), smoothstep(0.58, 0.84, c) * 0.62);
    tint = mix(tint, vec3(0.80, 0.84, 1.00), smoothstep(0.70, 1.0, thick) * (0.22 + 0.45 * stir));
    // (lit from the front and from the heart of it; the middle distance is the dark part)
    float heart = exp(-dot(p, p) * 3.2);
    float lit = 0.26 + 1.05 * exp(-k * 3.8) + 0.40 * smoothstep(0.62, 1.0, k) + heart * (0.30 + 3.0 * stir * stir);
    got += clear * gone * tint * lit * (1.0 + 0.55 * stir) * (1.0 - 0.40 * page);
    got += clear * stride * vec3(0.55, 0.50, 1.0) * heart * stir * stir * 1.1;
    clear *= 1.0 - gone;
  }
  // What's at the back, and stars at three depths, the far ones only where the fog's thin
  vec3 back = mix(vec3(0.030, 0.016, 0.110), vec3(0.075, 0.028, 0.190), 0.5 + 0.5 * n.y);
  got += clear * back;
  vec3 p1 = n + into * through * 0.30, p2 = n + into * through * 0.58, p3 = n + into * through * 0.90;
  float off = 1.0 - 0.92 * page;
  got += vec3(0.92, 0.94, 1.0) * stars(turn(spin * 0.55) * (sway * p1.xz + p1.xy).xy * 3.1 + 3.0, 420.0) * (0.35 + 0.65 * clear) * off;
  got += vec3(0.80, 0.84, 1.0) * stars(turn(spin * 0.38) * p2.xy * 5.2 + 11.0, 260.0) * (0.15 + 0.85 * clear) * 0.85 * off;
  got += vec3(0.95, 0.80, 1.0) * stars(turn(spin * 0.22) * p3.xy * 8.5 + 23.0, 170.0) * clear * 0.7 * off;
  // Stars drawn in to the middle as it fills
  float drawn = smoothstep(0.14, 0.40, stir);
  if (drawn > 0.0) {
    float slice = (atan(at.y, at.x) + spin * 0.3) * 4.4563, cell = floor(slice), g = hash(vec2(cell, 5.0));
    float f = fract(g * 7.0 + time * (0.5 + 0.7 * g)), out_ = 1.0 - f * f;
    vec2 d = vec2((fract(slice) - 0.5) * r * 0.22, r - out_ * 0.96);
    got += vec3(0.86, 0.80, 1.0) * exp(-d.x * d.x * 5200.0 - d.y * d.y * (d.y > 0.0 ? 420.0 : 5200.0)) * drawn * smoothstep(0.0, 0.2, f) * step(0.02, r);
  }

  // The glass: dark just inside its edge, the edge itself bright, and what's caught on it
  got *= 1.0 - 0.50 * smoothstep(0.70, 0.96, r) * (1.0 - rim);
  got += vec3(0.62, 0.52, 1.0) * rim * (0.50 + burn);
  got += vec3(0.85, 0.80, 1.0) * smoothstep(0.90, 0.995, r) * (0.16 + 0.35 * burn);
  vec3 off_ = reflect(ray, n);
  float quiet = 1.0 - 0.55 * page;
  got += vec3(1.0, 0.42, 0.30) * smoothstep(0.05, -0.75, off_.y) * (0.05 + 0.40 * rim);          // the red cloth, under it
  got += vec3(0.70, 0.62, 1.0) * smoothstep(0.35, 0.95, off_.y) * smoothstep(0.95, 0.55, abs(off_.x + 0.25)) * 0.10 * quiet;
  float candle = dot(n, normalize(vec3(0.60, 0.44, 0.67)));
  got += vec3(1.0, 0.80, 0.50) * (exp((candle - 1.0) * 170.0) * 0.95 + exp((candle - 1.0) * 22.0) * 0.17) * quiet;
  got += vec3(1.0, 0.72, 0.42) * exp((dot(n, normalize(vec3(-0.52, -0.55, 0.65))) - 1.0) * 60.0) * 0.13 * quiet;
  // (a long soft gleam down its left shoulder)
  float gleam = smoothstep(0.075, 0.0, abs(length(at - vec2(0.10, -0.08)) - 0.90)) * smoothstep(0.2, 0.9, dot(normalize(at + 1e-4), normalize(vec2(-0.75, 0.66))));
  got += vec3(0.80, 0.78, 1.0) * gleam * 0.26 * quiet;

  got = mix(got, vec3(1.0, 0.97, 1.0), clamp(flash, 0.0, 1.0));
  got = got / (1.0 + max(max(got.r, max(got.g, got.b)) - 0.92, 0.0));   // (the brightest eased off, not clipped)
  gl_FragColor = vec4(got, 1.0) * cover;
}`;

export type GlassLook = {
  time: number;
  spin: number;
  stir: number; // how full it is, 0 to 1
  told: number; // how far it's cleared for reading
  burn: number; // how bright its edge is
  flash: number;
  away: number; // the eye's distance, in the ball's own radii
  lean: [number, number];
  title: [number, number]; // how far it's risen, and how plain it is
  line: [number, number];
};

const LETTERS = 1024; // the words' picture, across the whole of the ball
// From fine to plain: fog steps first, and only then how many of the screen's pixels it has
const GRADES = [
  { steps: 14, most: 3 },
  { steps: 10, most: 3 },
  { steps: 7, most: 3 },
  { steps: 7, most: 2 },
];

// `most`: how many pixels across it'll ever be. The canvas is that size and never another: Safari stops
// showing one that's been made a new size after it's been drawn on. A smaller ball's drawn in its bottom
// left corner, and the canvas made so much bigger than the ball that the corner covers it (it's clipped)
export function createGlass(canvas: HTMLCanvasElement, most: number) {
  canvas.width = canvas.height = most;
  const gl = canvas.getContext("webgl", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: "high-performance" });
  if (!gl) return null;
  const compile = (type: number, source: string) => {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    return shader;
  };
  const programs = new Map<number, { program: WebGLProgram; where: (name: string) => WebGLUniformLocation | null }>();
  const programFor = (steps: number) => {
    const known = programs.get(steps);
    if (known) return known;
    const program = gl.createProgram()!;
    gl.attachShader(program, compile(gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragment(steps)));
    gl.bindAttribLocation(program, 0, "corner");
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      if (!gl.isContextLost()) console.error("[station] the crystal ball's glass", gl.getProgramInfoLog(program));
      return null;
    }
    const at = new Map<string, WebGLUniformLocation | null>();
    const one = { program, where: (name: string) => (at.has(name) ? at.get(name)! : (at.set(name, gl.getUniformLocation(program, name)), at.get(name)!)) };
    programs.set(steps, one);
    return one;
  };
  let grade = 0;
  if (!programFor(GRADES[0].steps)) return null;
  GRADES.forEach(({ steps }) => programFor(steps)); // (all of them now, while she's waking: made later, there'd be a hitch)

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.disable(gl.DEPTH_TEST);
  gl.enable(gl.SCISSOR_TEST);

  // The noise: one number a pixel, and beside it the same picture a slice further on, so that two
  // slices come out of one look
  const size = 256;
  const dots = new Uint8Array(size * size * 4);
  const plain = new Uint8Array(size * size);
  let seed = 7;
  for (let i = 0; i < plain.length; i += 1) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    plain[i] = seed >> 16;
  }
  for (let y = 0; y < size; y += 1)
    for (let x = 0; x < size; x += 1) {
      const i = y * size + x;
      dots[i * 4] = plain[((y + 239) & 255) * size + ((x + 37) & 255)];
      dots[i * 4 + 1] = plain[i];
      dots[i * 4 + 3] = 255;
    }
  const fog = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, fog);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, dots);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

  const letters = gl.createTexture();
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, letters);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  const sheet = document.createElement("canvas");
  sheet.width = sheet.height = LETTERS;

  // Slow for a while, and it's drawn a grade plainer. (Under 25 a second: a phone saving its battery
  // holds every page to 30, and there'd be nothing gained)
  let last = 0;
  let slow = 0;
  const pace = () => {
    const now = performance.now();
    const took = now - last;
    last = now;
    if (took > 250) return; // (put away meanwhile)
    slow = Math.max(0, slow + (took > 40 ? 1 : -0.5));
    if (slow > 24 && grade < GRADES.length - 1) {
      grade += 1;
      slow = -30;
    }
  };

  return {
    grade: () => grade,
    lost: () => gl.isContextLost(),
    // `paint` draws them: the answer in red, her line in green, on a square that's the ball's
    write: (paint: (ctx: CanvasRenderingContext2D, across: number) => void) => {
      const ctx = sheet.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = "#000";
      ctx.fillRect(0, 0, LETTERS, LETTERS);
      ctx.globalCompositeOperation = "lighter";
      paint(ctx, LETTERS);
      ctx.globalCompositeOperation = "source-over";
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, letters);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sheet);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    },
    // `across`: how wide the ball is on the page, in its pixels
    draw: (across: number, look: GlassLook) => {
      pace();
      const { steps, most: fine } = GRADES[grade];
      const it = programFor(steps) ?? programFor(GRADES[0].steps);
      if (!it) return;
      const wanted = Math.min(most, Math.ceil(across * Math.min(window.devicePixelRatio || 1, fine)));
      canvas.style.width = canvas.style.height = `${(most / wanted) * 100}%`;
      gl.viewport(0, 0, wanted, wanted);
      gl.scissor(0, 0, wanted, wanted);
      gl.useProgram(it.program);
      gl.uniform1i(it.where("noise"), 0);
      gl.uniform1i(it.where("words"), 1);
      (["time", "spin", "stir", "told", "burn", "flash", "away"] as const).forEach((name) => gl.uniform1f(it.where(name), look[name]));
      gl.uniform1f(it.where("fine"), 2 / wanted);
      (["lean", "title", "line"] as const).forEach((name) => gl.uniform2f(it.where(name), look[name][0], look[name][1]));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
    dispose: () => gl.getExtension("WEBGL_lose_context")?.loseContext(),
  };
}
