import { useEffect } from "react";
import { SpokenLine, useSpoken, type Said } from "../things/SpokenLine.tsx";
import { hush, lettered, sayLine } from "./voice.ts";

// What the fortune teller says for herself, apart from what comes up in the ball: a word when she
// wakes, one if you let go too soon, now and then one if you ask again, and one if she's kept waiting.
// In the ticketmaster's manner, and as few of them; she's seen it all already.
const LINES = {
  waking: ["You're late.", "I saw you coming.", "Sit.", "You again.", "I was awake.", "Hm. Taller.", "I knew you'd knock.", "Mind the candle."],
  early: ["Patience.", "Cold hands?", "I had it.", "Nearly.", "It was just clearing."],
  again: ["Again?", "Greedy.", "You didn't like that one.", "Go on.", "It won't change."],
  waiting: ["Well?", "Ask.", "The candle's not free.", "I can wait. I have.", "I know already. Ask."],
};
export type Moment = keyof typeof LINES;

// (never the same one twice running, whenever it was last said)
const last: Partial<Record<Moment, string>> = {};
export function wordFor(moment: Moment): { line: string } {
  const lines = LINES[moment].filter((line) => line !== last[moment]);
  const line = lines[Math.floor(Math.random() * lines.length)];
  last[moment] = line;
  return { line };
}

// Over the dark at the top of her hood, clear of her eyes and all that's under them
export default function TellerSays({ said }: { said: Said }) {
  const { line, shown } = useSpoken(said, 70, 2400);
  // (her voice goes along with the letters, and stops when the line does)
  useEffect(() => {
    if (!line) return;
    sayLine(line);
    return hush;
  }, [line]);
  useEffect(() => lettered(shown), [shown]);
  if (!line) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 flex justify-center px-4" style={{ top: "max(0.6rem, env(safe-area-inset-top))" }} data-says>
      <SpokenLine line={line} shown={shown} className="text-[24px] leading-tight [word-spacing:0.25em] md:text-[34px]" />
    </div>
  );
}
