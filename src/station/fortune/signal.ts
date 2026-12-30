// The fortune teller's turn, shared by the scene (teller.ts: she, her ball and her parlour) and
// what's laid over it (FortuneTeller.tsx: the question, the finger on the ball, and the words that
// come up in it). A plain object both sides read each frame, as the capsule machine's is
// (capsuleSignal.ts): the scene is its own chunk, and this keeps it that way.
//
// shut: the cupboard's shut, and she's asleep. waking: it's opened, and she comes to. ready: she's
// waiting on you. charging: your finger's on the ball. brimming: it's full, and she holds her
// breath. telling: it's let go, and the words are in the ball, till you ask again or leave.
export type TellerPhase = "shut" | "waking" | "ready" | "charging" | "brimming" | "telling";
// (on the page, in its own pixels: half its breadth and half its height, which are nearly but not
// quite the same, as it's below the middle of the view; `away` is how many of its own radii off the eye is)
export type Spot = { x: number; y: number; r: number; tall: number; away: number };

export const teller = {
  phase: "shut" as TellerPhase,
  since: 0, // performance.now() when the phase began
  here: false, // her model's in
  failed: false, // ...or it couldn't be fetched
  charge: 0, // 0 to 1: wound up by the scene while the ball's held, and run down when it isn't
  sure: 0.5, // how sure of it she is: the ball burns brighter for it
  ball: null as Spot | null, // where the ball is on the page, while the cupboard's open
  lean: { x: 0, y: 0 }, // how far round the eye is, in radians, for looking into it
  fine: false, // it's being drawn finely, over the scene (glass.ts): the scene needn't
  near: 0, // how far across half the ball is on the page once you're up to it, for fitting the words
  spoke: 0, // performance.now() when she last said something (TellerSays.tsx): her head moves with it
  // What's left of the page to stand in when a phone's keyboard is up over the rest
  room: null as { top: number; bottom: number } | null,
  // The page hears when she's awake, and when the ball's full
  onAwake: null as null | (() => void),
  onFull: null as null | (() => void),
  set(phase: TellerPhase) {
    this.phase = phase;
    this.since = performance.now();
  },
};

// How long things take (ms). `charge`: a finger on the ball till it lets go. `breath`: the least she
// holds it, full
export const TELLER_MS = { charge: 3000, breath: 380 };
// The flash as it lets go, `since` seconds after: one soft pulse, up in a moment and gone in half a second
export const flashAt = (since: number) => (since > 2 || since < 0 ? 0 : Math.min(1, since / 0.05) * Math.exp(-Math.max(0, since - 0.05) * 6));
// (from the door being half open: her Wake clip's length, a touch less)
export const TELLER_WAKES_MS = 1950;
