// How things hung under the canopy swing as you turn: turning stirs the air, and they swing
// with it and settle. The Halloween streamers' motion (halloween.ts), shared with the
// Christmas paper snowflakes (christmas.ts).

// `most`: the furthest it swings either way (radians)
export type Swinging = { angle: number; speed: number; most: number };

export const SWING_MOST = 1.3;

// Keeps track of which way you're facing (its yaw, round the upright): how far that's turned
// since the last time asked
export function turnWatcher() {
  let facing: number | null = null;
  return (yaw: number) => {
    let turned = facing === null ? 0 : yaw - facing;
    facing = yaw;
    if (turned > Math.PI) turned -= Math.PI * 2;
    if (turned < -Math.PI) turned += Math.PI * 2;
    // (a jump, not a turn: you've been put somewhere else)
    return Math.abs(turned) > 0.0005 && Math.abs(turned) < 0.5 ? turned : 0;
  };
}

// The turn sets one swinging, each in a row by its own amount. `way`: 1 if it goes towards +x
// as its angle grows, -1 if the other way, so that everything goes the same way about
export function pushByTurn(one: Swinging, turned: number, index: number, way: number) {
  one.speed = Math.max(-6, Math.min(6, one.speed + turned * (1.6 + (index % 3) * 0.35) * way));
}

// A pendulum, with the air's drag on the paper. False once it's hanging still
export function swing(one: Swinging, dt: number) {
  if (!one.angle && !one.speed) return false;
  one.speed += (-9 * Math.sin(one.angle) - 1.1 * one.speed) * dt;
  one.angle = Math.max(-one.most, Math.min(one.most, one.angle + one.speed * dt));
  if (Math.abs(one.angle) < 0.002 && Math.abs(one.speed) < 0.01) one.angle = one.speed = 0;
  return true;
}
