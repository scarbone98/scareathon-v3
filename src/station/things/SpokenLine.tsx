import { Fragment, useEffect, useRef, useState, type CSSProperties } from "react";
import { pixel } from "../style/theme.ts";

// How those who keep the station speak (the ticketmaster at his window and over his shop, the fortune
// teller in her cupboard): a line at a time, spelled out a letter at a time in pixel type, each letter
// trembling, then left to linger, then gone.

// `said`: what's to be said; a new object each time, so the same thing twice is said twice. null: nothing,
// and whatever was being said stops. Gives back the line while it's up, and how much of it is spelled out
export type Said = { line: string } | null;
export function useSpoken(said: Said, letterMs: number, lingerMs: number) {
  const [up, setUp] = useState<{ said: Said; shown: number }>({ said: null, shown: 0 });
  const last = useRef<Said>(null);
  useEffect(() => {
    if (last.current === said) return;
    last.current = said;
    setUp({ said, shown: said && window.matchMedia("(prefers-reduced-motion: reduce)").matches ? said.line.length : 0 });
  }, [said]);
  useEffect(() => {
    const { said: now, shown } = up;
    if (!now) return;
    const timer =
      shown < now.line.length
        ? window.setTimeout(() => setUp({ said: now, shown: shown + 1 }), now.line[shown] === " " ? 0 : letterMs)
        : window.setTimeout(() => setUp({ said: null, shown: 0 }), lingerMs);
    return () => window.clearTimeout(timer);
  }, [up, letterMs, lingerMs]);
  // (stopped: gone at once, not when the state's caught up)
  return { line: said ? up.said?.line ?? null : null, shown: up.shown };
}

const OUTLINE = "0 0 6px #000, 0 2px 0 #000, 2px 0 0 #000, -2px 0 0 #000, 0 -2px 0 #000";

// (`gently`: a smaller tremble, for smaller letters)
export function SpokenLine({ line, shown, className = "", gently = false, style }: { line: string; shown: number; className?: string; gently?: boolean; style?: CSSProperties }) {
  return (
    <p className={`text-center text-[#f4f1e8] ${className}`} style={{ ...pixel, textShadow: OUTLINE, ...style }} aria-live="polite" aria-label={line}>
      {/* (word by word, so a word never breaks across lines; letter by letter within) */}
      {line
        .slice(0, shown)
        .split(" ")
        .map((word, w) => (
          <Fragment key={w}>
            {w > 0 && " "}
            <span className="inline-block whitespace-nowrap" aria-hidden>
              {[...word].map((letter, i) => (
                <span key={i} className={`spoken-letter inline-block ${gently ? "is-gentle" : ""}`} style={{ animationDelay: `${-(((w * 7 + i) * 137) % 400)}ms` }}>
                  {letter}
                </span>
              ))}
            </span>
          </Fragment>
        ))}
      <style>{`
        @keyframes spoken-tremble { 0%, 100% { transform: translate(0, 0) } 25% { transform: translate(0.5px, -1px) } 50% { transform: translate(-0.5px, 0.5px) } 75% { transform: translate(0.5px, 1px) } }
        @keyframes spoken-tremble-gently { 0%, 100% { transform: translate(0, 0) } 25% { transform: translate(0.5px, -0.5px) } 50% { transform: translate(-0.5px, 0.5px) } 75% { transform: translate(0.5px, 0.5px) } }
        .spoken-letter { animation: spoken-tremble 0.4s steps(2) infinite }
        .spoken-letter.is-gentle { animation-name: spoken-tremble-gently }
        @media (prefers-reduced-motion: reduce) { .spoken-letter { animation: none } }
      `}</style>
    </p>
  );
}
