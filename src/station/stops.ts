// The station's layout. The visitor stands on the platform (the hub), facing the station
// board, and turns between headings, Inscryption-style; each object is a close-up stop
// they walk up to. Left to right: the end of the platform (a railing and a bench: the
// scenic view), the left-luggage lockers, the arcade cabinet, the station board, the flyer
// stand, the pigeonhole wall; then a side wall runs out towards the tracks, with the
// ticket counter let into its middle and the scoreboard above.

export type StopId = "bench" | "lockers" | "arcade" | "capsule" | "bulletin" | "events" | "tickets" | "departures" | "mail" | "cellar" | "tank";

// The trap door in the platform, between the arcade and the bench: one of the floor's slabs
// (they're 0.7 m square, laid from the wall and the end of the platform), and how far down
// its shaft the visitor is taken before the cellar's game takes over
export const HATCH = { x: -4.55, z: -0.45, size: 0.7, down: 2.6 };
// How long going through the Tiki Bar's door takes (the left cupboard under the flyers), up to
// where its page takes over
export const TIKI_DOOR_MS = 1300;
// The four views you turn between (left, the board, right, and the tracks behind you);
// the others are just where a stop steps back to, folded into one of the four
export type Heading = "front" | "right" | "back" | "left" | "table" | "mail" | "lockers";

export type Stop = {
  id: StopId;
  label: string;
  heading: Heading; // the way the visitor faces when they step back from it
  pos: [number, number, number]; // camera position for the close-up
  target: [number, number, number]; // what the camera looks at
  fit?: number; // metres that must fit across the screen, stepping back on narrow ones
  fitHeight?: number; // metres that must fit top to bottom, above a phone's held card
  phoneFit?: number; // on a tall, narrow screen, the width to fit instead of `fit` (less floor and ceiling)
  snug?: boolean; // stand exactly where it fits (closer too), not just far enough back
  seat?: boolean; // a place to sit: exactly here on every screen (no stepping back on phones)
};

// Clockwise, so "turn right" is the next entry: the board, the right, the tracks, the left
export const HEADINGS: Heading[] = ["front", "right", "back", "left"];
// Where each stop's heading turns up among the four
export const FOLD: Partial<Record<Heading, Heading>> = { table: "front", mail: "right", lockers: "left" };

// Where the visitor stands, and how they look along each heading. The camera looks
// down -z at yaw 0; the building's wall is at z = -2.2 and the tracks run along +z.
// A view with an object faces it (or its `aim`, on wide screens); these are the rest.
export const HUB = {
  pos: [-0.9, 1.6, 0.95] as [number, number, number],
  yaw: { front: 0, table: -0.6, mail: -0.9, right: -1.1, back: Math.PI, lockers: 0.9, left: 0.9 } as Record<Heading, number>,
  pitch: { front: 0.05, table: 0.02, mail: 0.02, right: 0.08, back: 0.04, lockers: 0.02, left: 0.04 } as Record<Heading, number>,
};

// `aim` is where a view looks (to take in a stretch of wall), on any screen
export const VIEWS: Record<Heading, { title: string; focus: StopId | null; aim?: [number, number, number] }> = {
  front: { title: "Wayside Station", focus: "bulletin", aim: [-0.9, 1.75, -2.2] },
  table: { title: "Flyer stand", focus: "events" },
  mail: { title: "Inbox", focus: "mail" },
  right: { title: "Ticket counter", focus: "tickets", aim: [3.1, 1.9, -1.3] },
  back: { title: "The tracks", focus: null },
  lockers: { title: "Left luggage", focus: "lockers" },
  // The bench at the end, the lockers, the arcade and the scoreboard over it
  left: { title: "Arcade cabinet", focus: "arcade", aim: [-4.4, 1.6, -1.0] },
};

export const STOPS: Record<StopId, Stop> = {
  // Sitting on the bench at the end of the platform, looking straight out: the scenic view
  bench: {
    id: "bench",
    label: "The bench",
    heading: "left",
    pos: [-5.75, 1.25, 0.3],
    target: [-9.75, 1.7, 1.7], // out over the tracks a little, towards the signal
    seat: true,
  },
  lockers: {
    id: "lockers",
    label: "Left luggage",
    heading: "lockers",
    // Right up to your own locker (top row, middle) and its open door, not the whole bank
    pos: [-5.2, 1.62, 0.4],
    target: [-5.42, 1.56, -1.75],
    fit: 1.3,
    fitHeight: 1.4,
    snug: true,
  },
  arcade: {
    id: "arcade",
    label: "Arcade cabinet",
    heading: "left",
    pos: [-3.0, 1.55, 0.35],
    target: [-3.0, 1.3, -1.75],
  },
  bulletin: {
    id: "bulletin",
    label: "Station board",
    heading: "front",
    pos: [-0.9, 1.9, 0.35],
    target: [-0.9, 1.85, -2.1],
    // The tall board and its sign: just their width across a phone, so they fill most of it
    fit: 2.18,
    fitHeight: 3.2,
    snug: true,
  },
  events: {
    id: "events",
    label: "Flyer stand",
    heading: "right", // stepping back, you face the right-hand view it stands in
    pos: [1.2, 1.75, 0.3],
    target: [1.2, 1.8, -1.9],
    fit: 2.1,
    fitHeight: 2.4,
    snug: true,
  },
  tickets: {
    id: "tickets",
    label: "Ticket counter",
    heading: "right",
    pos: [3.1, 1.6, 0],
    target: [5.25, 2.15, 0],
    fit: 2.3,
    fitHeight: 3.0,
    // (a phone frames the counter and its adverts close, without the floor and ceiling:
    // the outer adverts' edges can go off the sides)
    phoneFit: 2.0,
    snug: true,
  },
  capsule: {
    id: "capsule",
    label: "Capsule machine",
    heading: "left",
    // Right up to it: the machine (a little over a metre tall) fills the view, its crank to hand
    pos: [-2.25, 0.98, 0.5],
    target: [-2.25, 0.82, -1.9],
    fit: 0.8,
    fitHeight: 1.8,
    snug: true,
  },
  departures: {
    id: "departures",
    label: "Scoreboard",
    heading: "left",
    // Close enough that the board (1.6 by 1 m) fills the view
    pos: [-3.1, 2.5, 0.3],
    target: [-3.1, 2.4, -2.1],
    fit: 1.8,
    fitHeight: 1.15,
    snug: true,
  },
  // Down the trap door, where the cryptlin lives. This is standing over the open hatch,
  // looking in; from there the camera goes down the shaft (see the scene's poseFor and goTo)
  cellar: {
    id: "cellar",
    label: "The cellar",
    heading: "left",
    pos: [HATCH.x, 1.25, HATCH.z + 0.8],
    target: [HATCH.x, 0, HATCH.z],
    seat: true,
  },
  // The aquarium on top of the lockers: right up to its glass, which more than fills the view
  tank: {
    id: "tank",
    label: "The aquarium",
    heading: "lockers",
    pos: [-5.3, 2.33, 0.2],
    target: [-5.3, 2.33, -1.95],
    fit: 0.9,
    fitHeight: 0.42,
    snug: true,
  },
  mail: {
    id: "mail",
    label: "Pigeonholes",
    heading: "mail",
    pos: [3.9, 1.5, 0.4],
    target: [3.9, 1.35, -2.0],
    fit: 3.4, // the pigeonholes and the register beside them
    fitHeight: 2.3,
  },
};

// The aquarium on the lockers isn't open yet: its game is still being fitted out. Until it is,
// the tank isn't in the scene, can't be walked to, and has no shelf at the counter (the
// server keeps its own switch for that: server/routes/petItems.js)
export const AQUARIUM_OPEN = false;

export const STOP_IDS = (Object.keys(STOPS) as StopId[]).filter((id) => AQUARIUM_OPEN || id !== "tank");
// (the two that are games of their own, brought in over the scene: PetFrame)
export const isPetStop = (id: StopId | null): id is "cellar" | "tank" => id === "cellar" || id === "tank";

export const isStopId = (value: string | null): value is StopId =>
  value !== null && Object.prototype.hasOwnProperty.call(STOPS, value) && (AQUARIUM_OPEN || value !== "tank");

export const isHeading = (value: string | null): value is Heading =>
  value !== null && (HEADINGS as string[]).includes(value);

// Walks to an object, optionally opening something there (a tab, or a game in the arcade)
export type GoTo = (id: StopId, open?: string) => void;
