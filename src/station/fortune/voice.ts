// The fortune teller's voice: seven mumbled syllables of nobody's language, chattering along with what
// she says as its letters come, and once, slower and lower, under an answer as it rises in the ball. The
// way of it's from Sirocco, whose characters talk so (its scripts/voice.gd); the voice is hers alone. It's
// synthesised (art/station/voice/render_voices.py -> public/sounds/FortuneTeller.wav), nothing sampled.
//
// A browser lets nothing sound till it's been touched, so `wakeVoice` is called from a touch: the tap on her
// door, or, for somebody who came straight to her, the first there is. Till then she's simply silent:
// nothing's kept for later. It has an ear to nothing else that's playing (the radio on the bench goes on).

const CLIPS = "/sounds/FortuneTeller.wav";
export const SYLLABLES = 7;
export const SLOT = 0.5; // seconds: they're one after another in the file, each in as long a space

export type Tune = {
  every: number; // letters between syllables
  beat: number[]; // that gap's rhythm, in turn
  mel: number[]; // the tune, in semitones, in turn
  fall: number; // semitones lost a syllable along a sentence
  spread: number; // how far each wanders
};
const HERS: Tune = { every: 3.3, beat: [1, 1.5, 0.8], mel: [0, 4, -3, 2], fall: 0.45, spread: 0.03 };
const LEVEL = 0.33; // (as loud as Sirocco's: measured, see the notes in render_voices.py)

export type Sounded = [letter: number, syllable: number, pitch: number];

// (the same line's always said the same way)
function dice(text: string) {
  let seed = 2166136261;
  for (const letter of text) seed = Math.imul(seed ^ letter.charCodeAt(0), 16777619);
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Which letters have a syllable on them, and which, and how high: about one every few letters, at a word's
// start if one's nearly due, none over spaces and stops; up into a question, down at a full stop
export function plan(text: string, tune: Tune = HERS): Sounded[] {
  const roll = dice(text);
  const out: Sounded[] = [];
  let [gap, since, previous, sentence] = [0, 0, -1, 0];
  let inWord = false;
  [...text].forEach((letter, i) => {
    if (!/[\p{L}\p{N}]/u.test(letter)) {
      if (!/['’]/.test(letter)) inWord = false;
      if (/[.!?]/.test(letter)) {
        const tail = letter === "?" ? [1.25, 1.1] : letter === "!" ? [1.08] : [0.93];
        tail.forEach((by, back) => {
          const j = out.length - 1 - back;
          if (j >= 0 && j >= out.length - sentence) out[j][2] *= by;
        });
        [sentence, gap] = [0, 0];
      }
      return;
    }
    since += 1;
    const start = !inWord;
    inWord = true;
    if (since < gap && !(start && since >= gap - Math.max(1.5, tune.every * 0.25))) return;
    let k = Math.floor(roll() * SYLLABLES);
    if (k === previous) k = (k + 1 + Math.floor(roll() * (SYLLABLES - 1))) % SYLLABLES;
    previous = k;
    const semitones = tune.mel[sentence % tune.mel.length] - tune.fall * Math.min(sentence, 6);
    out.push([i, k, 2 ** (semitones / 12) * (1 + (roll() * 2 - 1) * tune.spread)]);
    gap = tune.every * tune.beat[sentence % tune.beat.length];
    sentence += 1;
    since = 0;
  });
  return out;
}

// Under an answer: a syllable a word, few and far between, going down, each let ring
export function answerPlan(answer: string, line: string): [seconds: number, syllable: number, pitch: number][] {
  const roll = dice(answer + line);
  const words = answer.split(/\s+/).filter(Boolean).length + Math.round(line.split(/\s+/).filter(Boolean).length / 4);
  const many = Math.min(5, Math.max(2, words));
  let previous = -1;
  return Array.from({ length: many }, (_, i) => {
    let k = Math.floor(roll() * SYLLABLES);
    if (k === previous) k = (k + 1 + Math.floor(roll() * (SYLLABLES - 1))) % SYLLABLES;
    previous = k;
    const semitones = -5 + [0, 2, -1, 1, -2][i] - 0.7 * i - (i === many - 1 ? 1.5 : 0);
    return [0.22 + i * 0.4 + roll() * 0.06, k, 2 ** (semitones / 12)];
  });
}

// One syllable, `at` seconds by the context's clock
export function sound(context: BaseAudioContext, out: AudioNode, clips: AudioBuffer, k: number, pitch: number, at: number, loud = 1) {
  const source = context.createBufferSource();
  source.buffer = clips;
  source.playbackRate.value = pitch;
  const level = context.createGain();
  level.gain.value = loud;
  source.connect(level).connect(out);
  source.start(at, k * SLOT, SLOT - 0.005);
  return source;
}
// What an answer's said through: her voice, and it again, duller and duller, dying away
export function echoing(context: BaseAudioContext, out: AudioNode) {
  const into = context.createGain();
  const [late, dull, again] = [context.createDelay(1), context.createBiquadFilter(), context.createGain()];
  late.delayTime.value = 0.19;
  dull.type = "lowpass";
  dull.frequency.value = 2600;
  again.gain.value = 0.46;
  into.connect(out);
  into.connect(late);
  late.connect(dull).connect(again).connect(late);
  again.connect(out);
  return into;
}

let context: AudioContext | null = null;
let clips: AudioBuffer | null = null;
let fetched: Promise<void> | null = null;
let voice: { out: GainNode; playing: AudioBufferSourceNode[] } | null = null; // what's being said now
let line: { sounded: Sounded[]; next: number; last: number } | null = null;

// From a touch, and only from one. Whatever can't be had (no sound on this device, the file not there) leaves
// her silent
export function wakeVoice() {
  try {
    type Web = typeof window & { webkitAudioContext?: typeof AudioContext };
    const Context = window.AudioContext ?? (window as Web).webkitAudioContext;
    if (!Context) return;
    if (!context) {
      context = new Context();
      document.addEventListener("visibilitychange", () => {
        if (document.hidden) {
          hush();
          void context?.suspend().catch(() => undefined);
        } else void context?.resume().catch(() => undefined);
      });
    }
    if (context.state !== "running") void context.resume().catch(() => undefined);
    fetched ??= fetch(CLIPS)
      .then((answer) => (answer.ok ? answer.arrayBuffer() : Promise.reject(new Error(`HTTP ${answer.status}`))))
      .then((bytes) => context!.decodeAudioData(bytes))
      .then((decoded) => void (clips = decoded))
      .catch(() => void (fetched = null)); // (tried again at the next touch)
  } catch {
    context = null;
  }
}
const able = () => (context && clips && context.state === "running" && !document.hidden ? context : null);

function begin() {
  hush();
  const now = able();
  if (!now) return null;
  const out = now.createGain();
  out.gain.value = LEVEL;
  out.connect(now.destination);
  voice = { out, playing: [] };
  return { now, out, playing: voice.playing };
}

// A line's begun: its syllables come as its letters do (`lettered`, how many are up)
export function sayLine(text: string) {
  if (!begin()) line = null;
  else line = { sounded: plan(text), next: 0, last: -1 };
}
export function lettered(shown: number) {
  const now = able();
  if (!now || !voice || !line) return;
  let due = -1;
  while (line.next < line.sounded.length && line.sounded[line.next][0] < shown) {
    due = line.next;
    line.next += 1;
  }
  // (late ones are let go by, never two on top of each other)
  if (due < 0 || now.currentTime - line.last < 0.09) return;
  line.last = now.currentTime;
  const [, k, pitch] = line.sounded[due];
  voice.playing.push(sound(now, voice.out, clips!, k, pitch, now.currentTime));
}
export function sayAnswer(answer: string, under: string) {
  const it = begin();
  if (!it) return;
  const through = echoing(it.now, it.out);
  answerPlan(answer, under).forEach(([seconds, k, pitch]) => it.playing.push(sound(it.now, through, clips!, k, pitch, it.now.currentTime + seconds, 0.92)));
}
// Stops: a very short fade, as a cut clicks
export function hush() {
  line = null;
  const was = voice;
  voice = null;
  if (!was || !context) return;
  const now = context.currentTime;
  was.out.gain.setValueAtTime(was.out.gain.value, now);
  was.out.gain.linearRampToValueAtTime(0, now + 0.04);
  was.playing.forEach((source) => {
    try {
      source.stop(now + 0.05);
    } catch {
      // (over already)
    }
  });
  window.setTimeout(() => was.out.disconnect(), 120);
}
