import type { AnimationAction } from "three";

// What the fortune teller's hands do, apart from the rest of her. Every move's a clip keyed in
// Blender (HANDS in art/station/build_teller.py), of her arms alone; this only picks them and says
// how fast. A sign starts and ends with her hands up either side of the ball, so any can follow any with
// nothing to blend, and she's never the same twice: four signs out of the dozen to a reading, no two
// readings running with the same four, one of three ways to let go, and things to do while she waits.

// (a clip, or part of one: from and to are how far through it, 0 to 1. `over`: seconds to blend into it)
type Step = { clip: string; seconds: number; from?: number; to?: number; over?: number };

const pick = <T,>(from: T[]) => from[Math.floor(Math.random() * from.length)];
const shuffled = <T,>(from: T[]) => {
  const all = [...from];
  for (let i = all.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [all[i], all[j]] = [all[j], all[i]];
  }
  return all;
};

// A sign's 26 frames: struck by the 7th, let go of from the 20th
const STRUCK = 7 / 26;
const LEAVING = 20 / 26;

export function createHands(actions: Map<string, AnimationAction>) {
  const named = (start: string) => [...actions.keys()].filter((name) => name.startsWith(start)).sort();
  const [signs, throws, fidgets] = [named("Sign"), named("Throw"), named("Fidget")];
  let playing: AnimationAction | null = null;
  let current = "";
  let queue: (Step & { gone: number; begun: boolean })[] = [];
  let lastSet = "";
  let lastThrow = "";
  let lastFidget = "";
  let rested = 0; // seconds till she next finds something to do

  const take = (name: string, over = 0) => {
    const next = actions.get(name);
    if (!next) return;
    if (next !== playing) {
      next.reset().play();
      next.paused = true; // (its time's set here)
      if (playing && over > 0) next.crossFadeFrom(playing, over, false);
      else {
        playing?.stop();
        next.stopFading().setEffectiveWeight(1);
      }
      playing = next;
    }
    current = name;
  };
  const through = () => (playing ? playing.time / playing.getClip().duration : 0);
  const lengthOf = (name: string) => actions.get(name)?.getClip().duration ?? 1;
  const then = (steps: Step[]) => {
    queue = steps.map((step) => ({ ...step, gone: 0, begun: false }));
  };
  // From whatever they're doing to up either side of the ball, the short way
  const toNeutral = (): Step[] => {
    const at = through();
    if (current.startsWith("Sign")) {
      if (at < STRUCK) return [{ clip: current, from: at, to: 0, seconds: at * 0.6 }];
      return [{ clip: current, from: Math.max(at, LEAVING), to: 1, seconds: (1 - Math.max(at, LEAVING)) * 0.6 }];
    }
    if (current === "Gather") return [{ clip: "Gather", from: at, to: 0, seconds: at * 0.25 }];
    if (current === "Raise") return [{ clip: "Raise", from: at, to: 1, seconds: (1 - at) * 0.28 }];
    return [{ clip: "Raise", seconds: 0.3, over: 0.14 }];
  };

  return {
    // What they're at, for looking into it
    now: () => ({ clip: current, at: through() }),
    rest: (over = 0.3) => then([{ clip: "ArmsRest", seconds: 0.01, over }]),
    wake: () => then([{ clip: "ArmsWake", seconds: lengthOf("ArmsWake"), over: 0.1 }, { clip: "ArmsRest", seconds: 0.01 }]),
    // The ball's held: `left` seconds till it's full. As many signs as there's time for, each quicker
    // than the last, and then her hands drawn in over it
    conjure: (left: number) => {
      const up = toNeutral();
      const spent = up.reduce((sum, step) => sum + step.seconds, 0) + 0.34;
      const time = Math.max(0, left - spent);
      const many = Math.min(4, time > 1.9 ? 4 : time > 1.2 ? 3 : time > 0.7 ? 2 : time > 0.3 ? 1 : 0);
      let chosen: string[] = [];
      for (let tries = 0; tries < 9; tries += 1) {
        chosen = shuffled(signs).slice(0, many);
        if (many < 4 || [...chosen].sort().join() !== lastSet) break;
      }
      if (many === 4) lastSet = [...chosen].sort().join();
      const shares = [1.3, 1.08, 0.92, 0.76].slice(0, many);
      const all = shares.reduce((sum, share) => sum + share, 0);
      then([...up, ...chosen.map((clip, i) => ({ clip, seconds: (time * shares[i]) / all })), { clip: "Gather", seconds: 0.3 }]);
      return chosen;
    },
    // Let go of early: down again
    lower: () => {
      const up = current === "Raise" ? [{ clip: "Raise", from: through(), to: 0, seconds: through() * 0.3 }] : [...toNeutral(), { clip: "Raise", from: 1, to: 0, seconds: 0.32 }];
      then([...up, { clip: "ArmsRest", seconds: 0.01 }]);
    },
    fling: () => {
      const way = pick(throws.filter((name) => name !== lastThrow));
      lastThrow = way;
      then([{ clip: way, seconds: lengthOf(way), over: current === "Gather" && through() > 0.98 ? 0 : 0.06 }, { clip: "ArmsTold", seconds: 0.01 }]);
      return way;
    },
    // While she's waiting on you: now and then, something small
    wait: (dt: number) => {
      if (queue.length || current !== "ArmsRest") {
        rested = 2 + Math.random() * 3.5;
        return;
      }
      rested -= dt;
      if (rested > 0) return;
      lastFidget = pick(fidgets.filter((name) => name !== lastFidget));
      then([{ clip: lastFidget, seconds: lengthOf(lastFidget) }, { clip: "ArmsRest", seconds: 0.01 }]);
    },
    // Straight to a pose, and still (for whoever's asked for nothing to move)
    still: (name: string) => {
      queue = [];
      take(name);
      if (playing) playing.time = 0;
    },
    update: (dt: number) => {
      let left = dt;
      while (queue.length && left >= 0) {
        const step = queue[0];
        if (!step.begun) {
          step.begun = true;
          take(step.clip, step.over);
        }
        const [from, to] = [step.from ?? 0, step.to ?? 1];
        step.gone += left;
        const k = step.seconds > 0 ? Math.min(1, step.gone / step.seconds) : 1;
        // (a hair short of the end: right on it, a clip that's played once counts itself as over)
        if (playing) playing.time = playing.getClip().duration * Math.min(0.9999, from + (to - from) * k);
        if (k < 1) return;
        left = step.gone - step.seconds;
        queue.shift();
      }
    },
  };
}
