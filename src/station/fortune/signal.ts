// The fortune teller's turn, shared by the scene (teller.ts: she, her ball and her parlour) and
// what's laid over it (FortuneTeller.tsx: the question, the finger on the ball, the answer and
// the printed fortune). A plain object both sides read each frame, as the capsule machine's is
// (capsuleSignal.ts): the scene is its own chunk, and this keeps it that way.
//
// shut: the cupboard's shut, and she's asleep. waking: it's opened, and she comes to. ready:
// she's waiting on you. gazing: your finger's on the ball. telling: the answer's come up in it.
// dealing: she slides it across the table, printed. served: you've got it.
export type TellerPhase = "shut" | "waking" | "ready" | "gazing" | "telling" | "dealing" | "served";
export type Spot = { x: number; y: number; r: number }; // on the page, in its own pixels

export const teller = {
  phase: "shut" as TellerPhase,
  since: 0, // performance.now() when the phase began
  here: false, // her model's in
  failed: false, // ...or it couldn't be fetched
  ball: null as Spot | null, // where the ball is on the page, while the cupboard's open
  card: null as Spot | null, // and the fortune on her table
  // The page hears when she's awake
  onAwake: null as null | (() => void),
  set(phase: TellerPhase) {
    this.phase = phase;
    this.since = performance.now();
  },
};

// How long each step takes (ms). `hold`: a finger on the ball before it answers
export const TELLER_MS = { hold: 1700, telling: 2500, dealing: 2300 };
// (from the door being half open: her Wake clip's length, a touch less)
export const TELLER_WAKES_MS = 1950;
