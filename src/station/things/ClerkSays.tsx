import { useEffect, useState } from "react";
import { SpokenLine, useSpoken, type Said } from "./SpokenLine.tsx";

// What the thing behind the ticket window says when you walk up: one line, picked at random,
// spelled out a letter at a time in big pixel type over the scene, each letter trembling,
// then gone. (Like a certain cabin-dwelling game master.)
const LINES = [
  "Ah. You.",
  "Tickets.",
  "Buy something.",
  "No refunds.",
  "Mind the gap.",
  "Still here?",
  "Don't stare.",
  "Read the runes.",
  "The train is late.",
  "Back again.",
  "Hm.",
  "Spend them.",
];

const LETTER_MS = 70;
const LINGER_MS = 2400;

export default function ClerkSays({ arrived }: { arrived: boolean }) {
  const [said, setSaid] = useState<Said>(null);
  // A fresh line each time you walk up
  useEffect(() => setSaid(arrived ? { line: LINES[Math.floor(Math.random() * LINES.length)] } : null), [arrived]);
  const { line, shown } = useSpoken(said, LETTER_MS, LINGER_MS);

  if (!line) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-[21%] z-20 flex justify-center px-5 md:bottom-[12%]">
      <SpokenLine line={line} shown={shown} className="max-w-[36rem] text-[26px] leading-snug [word-spacing:0.35em] md:text-[34px]" />
    </div>
  );
}
