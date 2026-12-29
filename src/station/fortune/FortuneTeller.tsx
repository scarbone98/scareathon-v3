import { Fragment, useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { fetchWithAuth } from "../../fetchWithAuth";
import { pixel, serif, typewriter } from "../style/theme.ts";
import { kindOf, read, type Bar, type Reading } from "./reading.ts";
import { teller, TELLER_MS, type TellerPhase } from "./signal.ts";

// What's laid over the fortune teller's parlour (she's in the scene: teller.ts): the slip you
// write your question on, the ball to hold a finger on, the answer that comes up in it, and the
// fortune she prints you. Nothing's kept: put the fortune down and it's gone.

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// The cocktails on your own Tiki Bar list: only read, never written (that page keeps it)
async function yourBar(session: Session | null | undefined): Promise<Bar> {
  if (!session) return { state: "signedout" };
  const answer = (async (): Promise<Bar> => {
    const response = await fetchWithAuth("/pet-save/tikibar");
    if (!response.ok) return { state: "shut" };
    const body = (await response.json()) as { data?: { save?: { drinks?: unknown } | null } };
    const list = Array.isArray(body.data?.save?.drinks) ? (body.data.save.drinks as { name?: unknown; rating?: unknown }[]) : [];
    const drinks = list
      .filter((drink) => typeof drink?.name === "string" && drink.name.trim())
      .map((drink) => ({ name: String(drink.name).trim(), rating: Number(drink.rating) || 0 }));
    return drinks.length ? { state: "yours", drinks } : { state: "empty" };
  })().catch((): Bar => ({ state: "shut" }));
  return Promise.race([answer, new Promise<Bar>((late) => window.setTimeout(() => late({ state: "shut" }), 5000))]);
}

// Small pictures in big pixels, for the controls: one character a pixel
const INK: Record<string, string> = { o: "#120a10", g: "#d09a38", y: "#f3d27a", v: "#8f7dff", w: "#e9e4ff" };
function Pixels({ rows, className }: { rows: string[]; className?: string }) {
  return (
    <svg viewBox={`0 0 ${rows[0].length} ${rows.length}`} shapeRendering="crispEdges" className={className} aria-hidden>
      {rows.map((row, y) => [...row].map((cell, x) => (cell === "." ? null : <rect key={`${x}-${y}`} x={x} y={y} width={1.02} height={1.02} fill={INK[cell]} />)))}
    </svg>
  );
}
const HAND = ["....oo......", "...owwo.....", "...owwo.....", "...owwooo...", "...owwowwoo.", ".o.owwowwowo", "owoowwwwwwwo", "owwowwwwwwwo", ".owwwwwwwwwo", "..owwwwwwwo.", "...owwwwwwo.", "...ooooooo.."];
const SHAKE = ["....oooooo....", "y...oggggo...y", ".y..owwwwo..y.", "y.y.owvvwo.y.y", ".y..ovwwvo..y.", "y.y.ovwwvo.y.y", ".y..owvvwo..y.", "y.y.owwwwo.y.y", ".y..owwwwo..y.", "y...ogyygo...y", "....oooooo...."];
const BALL = ["...oooo...", "..ovvvvo..", ".ovwvvvvo.", ".ovwvvvvo.", ".ovvvvvvo.", ".ovvvvvvo.", "..ovvvvo..", "..oggggo..", ".oggyyggo.", ".oooooooo."];

// A brass-rimmed button for one of them
function Token({ rows, label, onClick, className = "" }: { rows: string[]; label: string; onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`flex h-14 w-14 shrink-0 items-center justify-center border-2 border-[#d09a38] bg-[#3a1236] text-[#f3d27a] shadow-[inset_0_0_0_2px_#1c0c1a,3px_3px_0_rgba(0,0,0,0.6)] transition hover:bg-[#54204d] active:translate-y-px ${className}`}
    >
      <Pixels rows={rows} className="h-8 w-9" />
    </button>
  );
}

// The sign printed at the head of a fortune, by what it says
const LINE = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" } as const;
const SIGNS: Record<Reading["sign"], ReactNode> = {
  yes: (
    <>
      <circle cx="24" cy="24" r="8.5" fill="currentColor" />
      {Array.from({ length: 12 }, (_, i) => {
        const a = (i / 12) * Math.PI * 2;
        const long = i % 2 ? 17 : 21;
        return <line key={i} {...LINE} x1={24 + Math.cos(a) * 12.5} y1={24 + Math.sin(a) * 12.5} x2={24 + Math.cos(a) * long} y2={24 + Math.sin(a) * long} />;
      })}
    </>
  ),
  no: <path d="M31 8a17 17 0 1 0 0 32a14 16 0 0 1 0-32z" fill="currentColor" />,
  notyet: (
    <>
      <circle cx="24" cy="24" r="14" {...LINE} />
      <path d="M24 10a14 14 0 0 1 0 28z" fill="currentColor" />
    </>
  ),
  choice: (
    <g {...LINE}>
      <path d="M24 8v32M16 41h16M8 17l32-5M8 17l-5 12h10zM40 12l-5 12h10z" />
      <path d="M3 29a5 4 0 0 0 10 0zM35 24a5 4 0 0 0 10 0z" fill="currentColor" />
    </g>
  ),
  when: (
    <>
      <path d="M13 7h22M13 41h22M16 7c0 10 6 12 6 17s-6 7-6 17M32 7c0 10-6 12-6 17s6 7 6 17" {...LINE} />
      <path d="M18 39c1-6 4-7 6-9c2 2 5 3 6 9zM20 15h8c-1 3-3 5-4 7c-1-2-3-4-4-7z" fill="currentColor" />
    </>
  ),
  drink: (
    <>
      <path d="M8 13h32c-1 10-8 15-16 15s-15-5-16-15zM24 28v12M15 41h18M31 13l6-8" {...LINE} />
      <path d="M11 17h26c-2 6-7 8-13 8s-11-2-13-8z" fill="currentColor" />
    </>
  ),
  general: (
    <>
      <path d="M4 25c8-12 32-12 40 0c-8 12-32 12-40 0zM24 10V5M12 13l-3-4M36 13l3-4" {...LINE} />
      <circle cx="24" cy="25" r="6.5" fill="currentColor" />
    </>
  ),
};
const STAR = "M6 0l1.5 4.3H12L8.4 7l1.3 4.5L6 8.8 2.3 11.5 3.6 7 0 4.3h4.5z";

// The fortune, off the press: red and black on card
function Printed({ asked, reading }: { asked: string; reading: Reading }) {
  const long = reading.title.length;
  return (
    <div className="relative bg-[#efe0b8] px-7 pb-7 pt-6 text-center text-[#2a1c14]">
      <div className="pointer-events-none absolute inset-[7px] border-2 border-[#8a2a22]" aria-hidden />
      <div className="pointer-events-none absolute inset-[11px] border border-[#8a2a22]" aria-hidden />
      {["left-[3px] top-[3px]", "right-[3px] top-[3px]", "bottom-[3px] left-[3px]", "bottom-[3px] right-[3px]"].map((corner) => (
        <svg key={corner} viewBox="-1 -1 14 14" className={`pointer-events-none absolute h-[18px] w-[18px] bg-[#efe0b8] text-[#8a2a22] ${corner}`} aria-hidden>
          <path d={STAR} fill="currentColor" />
        </svg>
      ))}
      {asked && (
        <p className="line-clamp-3 break-words text-[17px] italic leading-snug text-[#5a4632]" style={serif}>
          {asked}
        </p>
      )}
      <svg viewBox="0 0 48 48" className="mx-auto mt-2 h-14 w-14 text-[#8a2a22]" aria-hidden>
        {SIGNS[reading.sign]}
      </svg>
      <p className={`mt-1 break-words leading-[1.05] ${long > 40 ? "text-[24px]" : long > 18 ? "text-[31px]" : "text-[42px]"}`} style={serif}>
        {reading.title}
      </p>
      {reading.sure && (
        <div className="mt-2 flex justify-center gap-1.5" role="img" aria-label={`${reading.sure} out of 5 sure`}>
          {[1, 2, 3, 4, 5].map((n) => (
            <svg key={n} viewBox="-1 -1 14 14" className="h-[18px] w-[18px] text-[#8a2a22]" aria-hidden>
              <path d={STAR} fill={n <= reading.sure! ? "currentColor" : "none"} stroke="currentColor" strokeWidth={0.9} />
            </svg>
          ))}
        </div>
      )}
      <p className="mt-2.5 text-[16px] leading-snug" style={typewriter}>
        {reading.line}
      </p>
    </div>
  );
}

// Whether the phone has to be asked before it says it's being shaken (iPhones do, and only
// from a tap; the rest just say, or haven't anything to say it with)
type Asks = { requestPermission?: () => Promise<string> };
const motion = () => window.DeviceMotionEvent as unknown as Asks | undefined;
const mustAsk = () => typeof motion()?.requestPermission === "function" && window.matchMedia("(pointer: coarse)").matches;
const SHAKE_AT = 11; // m/s² of the phone's own movement (as at the arcade: CartridgeArcade.tsx)

const HELD: CSSProperties = { WebkitTouchCallout: "none", WebkitUserSelect: "none", userSelect: "none", touchAction: "none" };

export default function FortuneTeller({ session }: { session: Session | null | undefined }) {
  const [phase, setPhase] = useState<TellerPhase>(teller.phase);
  const [question, setQuestion] = useState("");
  const [reading, setReading] = useState<{ asked: string; answer: Reading } | null>(null);
  const [offerShake, setOfferShake] = useState(mustAsk); // (there's a button to ask with, till there's an answer)
  const slip = useRef<HTMLInputElement>(null);
  const over = useRef<HTMLDivElement>(null); // laid over the ball, wherever it is
  const card = useRef<HTMLDivElement>(null);
  const holding = useRef(false); // a finger's on the ball
  const turn = useRef(0); // each go at the ball has its number, so one let go of can't answer
  const latest = useRef({ question, session });
  latest.current = { question, session };

  const go = useCallback((next: TellerPhase) => {
    teller.set(next);
    setPhase(next);
  }, []);

  // She wakes as the cupboard opens (the scene says when she has), and sleeps when you've gone
  useEffect(() => {
    teller.onAwake = () => setPhase("ready");
    return () => {
      teller.onAwake = null;
      turn.current += 1;
      teller.set("shut");
    };
  }, []);

  // What's laid over the ball goes where the ball goes
  useEffect(() => {
    let frame = 0;
    const follow = () => {
      frame = requestAnimationFrame(follow);
      const box = over.current;
      if (!box) return;
      const at = teller.ball;
      box.style.visibility = at ? "visible" : "hidden";
      if (!at) return;
      box.style.transform = `translate(${at.x - at.r}px, ${at.y - at.r}px)`;
      box.style.width = box.style.height = box.style.fontSize = `${at.r * 2}px`;
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, []);

  const ask = useCallback(() => {
    if (teller.phase !== "ready") return;
    slip.current?.blur();
    turn.current += 1;
    const mine = turn.current;
    const later = (ms: number, then: () => void) => window.setTimeout(() => mine === turn.current && then(), ms);
    const asked = latest.current.question.trim();
    go("gazing");
    const bar = kindOf(asked) === "drink" ? yourBar(latest.current.session) : Promise.resolve(null);
    later(TELLER_MS.hold, () => {
      void bar.then((drinks) => {
        if (mine !== turn.current) return;
        holding.current = false;
        setReading({ asked, answer: read(asked, drinks) });
        go("telling");
        later(TELLER_MS.telling, () => {
          go("dealing");
          later(reducedMotion() ? 500 : TELLER_MS.dealing, () => go("served"));
        });
      });
    });
  }, [go]);
  const hold = () => {
    if (teller.phase !== "ready") return;
    holding.current = true;
    ask();
  };
  // A finger lifted too soon: the mist settles, and nothing's said
  const letGo = useCallback(() => {
    if (!holding.current) return;
    holding.current = false;
    if (teller.phase !== "gazing") return;
    turn.current += 1;
    go("ready");
  }, [go]);
  useEffect(() => {
    const away = () => document.hidden && letGo();
    window.addEventListener("pointerup", letGo);
    window.addEventListener("pointercancel", letGo);
    window.addEventListener("blur", letGo);
    document.addEventListener("visibilitychange", away);
    return () => {
      window.removeEventListener("pointerup", letGo);
      window.removeEventListener("pointercancel", letGo);
      window.removeEventListener("blur", letGo);
      document.removeEventListener("visibilitychange", away);
    };
  }, [letGo]);

  // Or the phone's shaken
  useEffect(() => {
    let before: { x: number; y: number; z: number } | null = null;
    const onMotion = (event: DeviceMotionEvent) => {
      if (event.acceleration?.x != null || event.accelerationIncludingGravity?.x != null) setOfferShake(false); // (it's telling us already)
      const own = event.acceleration;
      let force = 0;
      if (own && own.x !== null && own.y !== null && own.z !== null) force = Math.hypot(own.x, own.y, own.z);
      else {
        // (no telling its own movement from gravity: how sharply the two together change)
        const all = event.accelerationIncludingGravity;
        if (!all || all.x === null || all.y === null || all.z === null) return;
        const now = { x: all.x, y: all.y, z: all.z };
        if (before) force = Math.hypot(now.x - before.x, now.y - before.y, now.z - before.z);
        before = now;
      }
      if (force > SHAKE_AT) ask();
    };
    window.addEventListener("devicemotion", onMotion);
    return () => window.removeEventListener("devicemotion", onMotion);
  }, [ask]);
  const askToShake = () => {
    motion()
      ?.requestPermission?.()
      .then(() => setOfferShake(false))
      .catch(() => setOfferShake(false));
  };

  // The fortune comes up off her table into your hand
  useEffect(() => {
    if (phase !== "served") return;
    const paper = card.current;
    if (!paper) return;
    paper.focus({ preventScroll: true });
    const from = teller.card;
    if (!from || reducedMotion()) return;
    const box = paper.getBoundingClientRect();
    const [dx, dy] = [from.x - (box.left + box.width / 2), from.y - (box.top + box.height / 2)];
    paper.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${(from.r * 2) / box.width}) rotate(5deg)` }, { transform: "none" }], { duration: 480, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" });
  }, [phase]);
  const putDown = () => {
    setReading(null);
    setQuestion("");
    go("ready");
  };

  const answer = phase === "telling" ? reading?.answer.ball : null;
  const words = answer?.split(" ") ?? [];
  // (as big as fits in the glass: by its longest word, and by how much of it there is)
  const size = answer ? Math.min(0.3, 1.25 / Math.max(...words.map((word) => word.length)), 0.95 / Math.sqrt(answer.length)) : 0;
  return (
    <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
      <div ref={over} className="absolute left-0 top-0" style={{ visibility: "hidden" }}>
        {(phase === "ready" || phase === "gazing") && (
          <button
            type="button"
            aria-label="Hold the crystal ball"
            className="fortune-ball pointer-events-auto absolute inset-0 rounded-full"
            style={{ ...HELD, outline: "none" }}
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              event.preventDefault();
              hold();
            }}
            onContextMenu={(event) => event.preventDefault()}
            onKeyDown={(event) => {
              if (event.key !== " " && event.key !== "Enter") return;
              event.preventDefault();
              if (!event.repeat) hold();
            }}
            onKeyUp={letGo}
          >
            <svg viewBox="0 0 100 100" className="absolute -inset-[9%] h-[118%] w-[118%] overflow-visible" aria-hidden>
              <circle cx="50" cy="50" r="47" fill="none" stroke="#f3d27a" strokeWidth={phase === "gazing" ? 1.2 : 2.6} strokeDasharray="1.5 4.4" opacity={0.8} className="fortune-ring" />
              {phase === "gazing" && <circle cx="50" cy="50" r="47" fill="none" stroke="#f3d27a" strokeWidth="2.6" pathLength={1} strokeDasharray={1} transform="rotate(-90 50 50)" className="fortune-fill" />}
            </svg>
            {phase === "ready" && <Pixels rows={HAND} className="fortune-hand absolute left-[34%] top-[36%] h-[42%] w-[42%]" />}
          </button>
        )}
        {answer && (
          <div className="absolute inset-0 flex items-center justify-center" aria-hidden>
            <p className="fortune-answer w-[88%] text-center leading-[1.02] text-[#f1ecff]" style={{ ...pixel, fontSize: `${size}em` }}>
              {words.map((word, w) => (
                <Fragment key={w}>
                  {w > 0 && " "}
                  <span className="inline-block whitespace-nowrap">
                    {[...word].map((letter, i) => (
                      <span key={i} className="fortune-rise inline-block" style={{ animationDelay: `${(w * 3 + i) * 55}ms` }}>
                        <span className="fortune-letter inline-block" style={{ animationDelay: `${-(((w * 7 + i) * 137) % 400)}ms` }}>
                          {letter}
                        </span>
                      </span>
                    ))}
                  </span>
                </Fragment>
              ))}
            </p>
          </div>
        )}
      </div>

      {/* The slip to write on */}
      {phase === "ready" && (
        <form
          className="fortune-slip pointer-events-auto absolute inset-x-0 mx-auto flex w-[min(92vw,30rem)] items-stretch gap-2.5"
          style={{ bottom: "calc(max(0.5rem, env(safe-area-inset-bottom)) + 3.6rem)" }}
          onSubmit={(event) => {
            event.preventDefault();
            slip.current?.blur();
          }}
        >
          <label className="relative flex min-w-0 flex-1 items-center bg-[#efe0b8] pl-4 pr-1 text-[#8a2a22] shadow-[3px_3px_0_rgba(0,0,0,0.6)] outline-2 outline-offset-2 outline-[#f3d27a] focus-within:outline">
            <span className="pointer-events-none absolute inset-[4px] border border-[#8a2a22]/70" aria-hidden />
            <svg viewBox="0 0 24 24" className="h-6 w-6 shrink-0" aria-hidden>
              <path d="M21 2C12 3 7 8 6 15l-3 7 1.5.4L7 17c7 0 12-5 14-15z" fill="currentColor" />
              <path d="M17 6C12 9 9 12 7 17" stroke="#efe0b8" strokeWidth="1.1" fill="none" />
            </svg>
            {/* (18 px: under 16, an iPhone zooms in on it) */}
            <input
              ref={slip}
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              maxLength={160}
              enterKeyHint="done"
              autoComplete="off"
              aria-label="Your question"
              className="h-14 min-w-0 flex-1 bg-transparent px-2 text-[18px] text-[#2a1c14]"
              style={{ ...serif, outline: "none" }}
            />
            {question && (
              <button
                type="button"
                onClick={() => {
                  setQuestion("");
                  slip.current?.focus();
                }}
                aria-label="Clear"
                className="relative flex h-11 w-11 shrink-0 items-center justify-center"
              >
                <svg viewBox="0 0 12 12" className="h-4 w-4" aria-hidden>
                  <path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="2" />
                </svg>
              </button>
            )}
          </label>
          {offerShake && <Token rows={SHAKE} label="Shake the phone" onClick={askToShake} />}
        </form>
      )}

      {/* The fortune, in your hand */}
      {phase === "served" && reading && (
        <div className="fortune-served pointer-events-auto absolute inset-0 flex flex-col items-center justify-center gap-6 bg-black/45 px-6 pb-16 pt-6">
          <div ref={card} tabIndex={-1} role="status" className="max-h-full w-full max-w-[21rem] overflow-y-auto shadow-[0_18px_40px_rgba(0,0,0,0.7)]" style={{ outline: "none" }}>
            <Printed asked={reading.asked} reading={reading.answer} />
          </div>
          <Token rows={BALL} label="Ask again" onClick={putDown} className="fortune-again" />
        </div>
      )}
      <style>{`
        .fortune-answer { text-shadow: 0 0 0.35em #a89bff, 0 0 0.9em #5a48ff, 0 0.05em 0 #0a0620 }
        @keyframes fortune-rise { from { opacity: 0; transform: translateY(0.9em) rotate(38deg) scale(0.3); filter: blur(5px) } to { opacity: 1; transform: none; filter: none } }
        .fortune-rise { animation: fortune-rise 0.7s cubic-bezier(0.2, 0.7, 0.3, 1) both }
        @keyframes fortune-tremble { 0%, 100% { transform: translate(0, 0) } 25% { transform: translate(0.5px, -1px) } 50% { transform: translate(-0.5px, 0.5px) } 75% { transform: translate(0.5px, 1px) } }
        .fortune-letter { animation: fortune-tremble 0.4s steps(2) infinite }
        @keyframes fortune-turn { to { transform: rotate(360deg) } }
        .fortune-ring { transform-origin: 50px 50px; animation: fortune-turn 24s linear infinite }
        @keyframes fortune-fill { from { stroke-dashoffset: 1 } to { stroke-dashoffset: 0 } }
        .fortune-fill { animation: fortune-fill ${TELLER_MS.hold}ms linear both }
        @keyframes fortune-press { 0%, 60%, 100% { transform: none; opacity: 0.8 } 78% { transform: translateY(7%) scale(0.9); opacity: 1 } }
        .fortune-hand { animation: fortune-press 2.4s ease-in-out infinite }
        .fortune-ball:focus-visible .fortune-ring { stroke-width: 5; opacity: 1 }
        @keyframes fortune-in { from { opacity: 0 } to { opacity: 1 } }
        .fortune-slip, .fortune-served { animation: fortune-in 0.35s ease-out both }
        .fortune-again { animation: fortune-in 0.4s ease-out 0.5s both }
        @media (prefers-reduced-motion: reduce) { .fortune-rise, .fortune-letter, .fortune-ring, .fortune-hand { animation: none } }
      `}</style>
    </div>
  );
}
