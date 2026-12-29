import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { fetchWithAuth } from "../../fetchWithAuth";
import { pixel, serif } from "../style/theme.ts";
import { kindOf, read, type Bar, type Reading } from "./reading.ts";
import { teller, TELLER_MS, type TellerPhase } from "./signal.ts";

// What's laid over the fortune teller's parlour (she's in the scene: teller.ts): the slip you write
// your question on, the ball to hold a finger on, and the words that come up in it. They stay till
// you ask again or go. Nothing's kept.

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// What's on the Tiki Bar: one bar, for anybody to see (src/pages/TikiBar/bar.ts). null: she couldn't see
function theBar(): Promise<Bar> {
  const answer = (async (): Promise<Bar> => {
    const response = await fetchWithAuth("/tiki-bar/drinks");
    if (!response.ok) return null;
    const body = (await response.json()) as { data?: { drinks?: unknown } };
    // (none, until somebody has changed what it opened with)
    const list = Array.isArray(body.data?.drinks) ? (body.data.drinks as { name?: unknown; rating?: unknown }[]) : [];
    return list.filter((drink) => typeof drink?.name === "string" && drink.name.trim()).map((drink) => ({ name: String(drink.name).trim(), rating: Number(drink.rating) || 0 }));
  })().catch((): Bar => null);
  return Promise.race([answer, new Promise<Bar>((late) => window.setTimeout(() => late(null), 5000))]);
}

// Small pictures in big pixels, for the controls: one character a pixel
const INK: Record<string, string> = { o: "#120a10", y: "#f3d27a", w: "#fffaf0", s: "#cfc3e6" };
function Pixels({ rows, className }: { rows: string[]; className?: string }) {
  return (
    <svg viewBox={`0 0 ${rows[0].length} ${rows.length}`} shapeRendering="crispEdges" className={className} aria-hidden>
      {rows.map((row, y) => [...row].map((cell, x) => (cell === "." ? null : <rect key={`${x}-${y}`} x={x} y={y} width={1.02} height={1.02} fill={INK[cell]} />)))}
    </svg>
  );
}
const HAND = [".....oo......", "....owwo.....", "....owwo.....", "....owwooo...", "....owwowwoo.", ".oo.owwowwowo", "owwoowwwwwwwo", "owwwowwwwwwwo", ".owwwwwwwwwwo", "..owwwwwwwwo.", "..osswwwwsso.", "...ossssssso.", "...oooooooo.."];
const AGAIN = ["....yyyyy..y", "...yy...yyyy", "..yy.....yyy", ".yy.....yyyy", ".yy.........", ".yy.........", ".yy.......yy", "..yy.....yy.", "...yy...yy..", "....yyyyy..."];

// The words in the ball: what she says, as big as goes, and under it what she says of it. Laid out for
// the size the ball will be once you're up to it, and drawn to whatever size it is on the way
function Words({ reading }: { reading: Reading }) {
  const box = useRef<HTMLDivElement>(null);
  const [lettered, setLettered] = useState(0); // (again once the letters have come: they're not the size of their stand-ins)
  useEffect(() => {
    let here = true;
    void document.fonts?.load(`20px ${pixel.fontFamily.split(",")[0]}`).then(() => here && setLettered((n) => n + 1), () => undefined);
    return () => {
      here = false;
    };
  }, []);
  const [r, setR] = useState(teller.near);
  useEffect(() => {
    const again = window.setInterval(() => setR(teller.near), 400); // (the phone's been turned)
    return () => window.clearInterval(again);
  }, []);
  useLayoutEffect(() => {
    const it = box.current;
    if (!it) return;
    const [title, line] = [it.children[0] as HTMLElement, it.children[1] as HTMLElement];
    const biggest = Math.min(r * 0.42, 76);
    // (each size, the biggest first, at each breadth: the first whose corners are inside the glass.
    // Words are kept whole if there's any way to; the longest there could be are broken)
    for (const broken of [false, true]) {
      title.style.overflowWrap = broken ? "anywhere" : "normal";
      for (let size = biggest; size >= 17; size -= Math.max(1, size * 0.05)) {
        title.style.fontSize = `${size}px`;
        line.style.fontSize = `${Math.min(24, Math.max(16, Math.min(size * 0.5, r * 0.125)))}px`;
        for (const across of [1.42, 1.56, 1.28, 1.68, 1.14]) {
          it.style.width = `${across * r}px`;
          if (title.scrollWidth > title.clientWidth + 1) continue;
          if (Math.hypot((across * r) / 2, it.offsetHeight / 2) <= r * 0.955) return;
        }
      }
    }
    it.style.width = `${1.5 * r}px`;
  }, [reading, r, lettered]);
  return (
    <div className="fortune-words absolute left-1/2 top-1/2 flex items-center justify-center" style={{ ...pixel, width: r * 2, height: r * 2, marginLeft: -r, marginTop: -r }} data-words aria-hidden>
      <div ref={box} className="text-center" style={{ textWrap: "balance" }}>
        <p className="leading-[1.04] text-white">{reading.title}</p>
        <p className="mt-[0.45em] leading-[1.18] text-[#e4dcff]">{reading.line}</p>
      </div>
    </div>
  );
}

const HELD: CSSProperties = { WebkitTouchCallout: "none", WebkitUserSelect: "none", userSelect: "none", touchAction: "none" };
const HINT = { after: 4000, lasts: 3200 };

export default function FortuneTeller() {
  const [phase, setPhase] = useState<TellerPhase>(teller.phase);
  const [question, setQuestion] = useState("");
  const [writing, setWriting] = useState(false);
  const [reading, setReading] = useState<Reading | null>(null);
  const [room, setRoom] = useState(teller.room); // what the phone's keyboard leaves
  const [hint, setHint] = useState<"later" | "now" | "done">("later");
  const slip = useRef<HTMLInputElement>(null);
  const over = useRef<HTMLDivElement>(null); // laid over the ball, wherever it is
  const filled = useRef<SVGCircleElement>(null);
  const holding = useRef(false); // a finger's on the ball
  const turn = useRef(0); // each go at the ball has its number, so one that's over can't answer
  const asking = useRef<{ question: string; bar: Promise<Bar> }>({ question: "", bar: Promise.resolve(null) });

  const go = useCallback((next: TellerPhase) => {
    teller.set(next);
    setPhase(next);
  }, []);

  // She wakes as the cupboard opens (the scene says when she has), and sleeps when you've gone. The
  // ball lets go by itself when it's full, after a breath
  useEffect(() => {
    teller.onAwake = () => setPhase("ready");
    teller.onFull = () => {
      const mine = ++turn.current;
      holding.current = false;
      setPhase("brimming");
      const { question: asked, bar } = asking.current;
      void Promise.all([bar, new Promise((held) => window.setTimeout(held, TELLER_MS.breath))]).then(([drinks]) => {
        if (mine !== turn.current) return;
        const answer = read(asked, drinks);
        teller.sure = answer.sure ? (answer.sure - 1) / 4 : 0.5;
        setReading(answer);
        go("telling");
      });
    };
    const turns = turn;
    return () => {
      teller.onAwake = teller.onFull = null;
      turns.current += 1;
      teller.set("shut");
    };
  }, [go]);

  // What's laid over the ball goes where the ball goes, and the line round it fills as it does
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
      box.style.width = box.style.height = `${at.r * 2}px`;
      const words = box.querySelector<HTMLElement>("[data-words]");
      if (words && teller.near) words.style.transform = `scale(${at.r / teller.near})`;
      filled.current?.setAttribute("stroke-dashoffset", String(1 - teller.charge));
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, []);

  // A phone's keyboard comes up over the page: she's moved into what's left of it, and the slip with her
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const measure = () => {
      const up = document.activeElement === slip.current && window.innerHeight - view.height > 140 && view.scale < 1.05;
      teller.room = up ? { top: view.offsetTop, bottom: view.offsetTop + view.height } : null;
      setRoom(teller.room);
    };
    view.addEventListener("resize", measure);
    view.addEventListener("scroll", measure);
    window.addEventListener("focusin", measure);
    window.addEventListener("focusout", measure);
    return () => {
      view.removeEventListener("resize", measure);
      view.removeEventListener("scroll", measure);
      window.removeEventListener("focusin", measure);
      window.removeEventListener("focusout", measure);
      teller.room = null;
    };
  }, []);

  // If the ball isn't touched for a while, a hand points it out: once, and not over somebody writing
  useEffect(() => {
    if (hint === "done") return;
    if (hint === "now") {
      const away = window.setTimeout(() => setHint("done"), HINT.lasts);
      return () => window.clearTimeout(away);
    }
    if (phase !== "ready" || writing) return;
    const show = window.setTimeout(() => setHint("now"), HINT.after);
    return () => window.clearTimeout(show);
  }, [phase, writing, hint]);

  const hold = () => {
    if (teller.phase !== "ready") return;
    slip.current?.blur();
    setHint("done");
    holding.current = true;
    const asked = question.trim();
    asking.current = { question: asked, bar: kindOf(asked) === "drink" ? theBar() : Promise.resolve(null) };
    go("charging");
  };
  // A finger lifted too soon: the ball runs down, and nothing's said
  const letGo = useCallback(() => {
    if (!holding.current) return;
    holding.current = false;
    if (teller.phase === "charging") go("ready");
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

  const askAgain = () => {
    turn.current += 1;
    setReading(null);
    setQuestion("");
    go("ready");
  };

  const under = "calc(max(0.5rem, env(safe-area-inset-bottom)) + 3.6rem)";
  return (
    <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
      <div ref={over} className="absolute left-0 top-0" style={{ visibility: "hidden" }}>
        {(phase === "ready" || phase === "charging" || phase === "brimming") && (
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
            <svg viewBox="0 0 100 100" className="absolute -inset-[5%] h-[110%] w-[110%] overflow-visible" aria-hidden>
              <circle cx="50" cy="50" r="48.5" fill="none" stroke="#f3d27a" strokeWidth="1.4" strokeDasharray="1.2 4.88" opacity={0.75} className="fortune-ring" />
              <circle ref={filled} cx="50" cy="50" r="48.5" fill="none" stroke="#fff2c4" strokeWidth="1.8" pathLength={1} strokeDasharray="1 1" strokeDashoffset={1} transform="rotate(-90 50 50)" />
            </svg>
          </button>
        )}
        {hint === "now" && phase === "ready" && !writing && (
          <div className="fortune-hint absolute left-1/2 top-full -ml-6 mt-1 h-12 w-12" aria-hidden>
            <Pixels rows={HAND} className="fortune-point h-full w-full" />
          </div>
        )}
        {phase === "telling" && reading && <Words reading={reading} />}
      </div>
      {/* (the same, for whoever's having the page read to them) */}
      <p className="sr-only" role="status">
        {phase === "telling" && reading ? `${reading.title}. ${reading.line}` : ""}
      </p>

      {/* The slip to write on */}
      {phase === "ready" && (
        <form
          className="fortune-slip pointer-events-auto absolute inset-x-0 mx-auto w-[min(92vw,30rem)]"
          style={room ? { top: room.bottom - 66 } : { bottom: under }}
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
              onFocus={() => setWriting(true)}
              onBlur={() => setWriting(false)}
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
        </form>
      )}

      {/* Again */}
      {phase === "telling" && (
        <button
          type="button"
          onClick={askAgain}
          aria-label="Ask again"
          title="Ask again"
          className="fortune-again pointer-events-auto absolute left-1/2 -ml-8 flex h-14 w-16 items-center justify-center border-2 border-[#d09a38] bg-[#3a1236] shadow-[inset_0_0_0_2px_#1c0c1a,3px_3px_0_rgba(0,0,0,0.6)] transition hover:bg-[#54204d] active:translate-y-px"
          style={{ bottom: "max(0.5rem, env(safe-area-inset-bottom))" }}
        >
          <Pixels rows={AGAIN} className="h-8 w-9" />
        </button>
      )}
      <style>{`
        .fortune-words { text-shadow: 0 0 6px #0b0530, 0 0 14px #2a14a0, 0 2px 0 #0a0620; animation: fortune-part 0.55s ease-out ${reducedMotion() ? 0 : TELLER_MS.words}ms both }
        @keyframes fortune-part { from { opacity: 0; filter: blur(9px) } to { opacity: 1; filter: none } }
        @keyframes fortune-turn { to { transform: rotate(360deg) } }
        .fortune-ring { transform-origin: 50px 50px; animation: fortune-turn 24s linear infinite }
        .fortune-ball:focus-visible .fortune-ring { stroke-width: 4; opacity: 1 }
        .fortune-hint { filter: drop-shadow(0 0 1px #fff2c4) drop-shadow(0 3px 0 rgba(0,0,0,0.55)); animation: fortune-shown ${HINT.lasts}ms ease both }
        @keyframes fortune-shown { 0%, 100% { opacity: 0 } 12%, 80% { opacity: 1 } }
        .fortune-point { animation: fortune-point 0.62s cubic-bezier(0.35, 0, 0.4, 1) infinite alternate }
        @keyframes fortune-point { from { transform: translateY(11px) } to { transform: translateY(0) } }
        @keyframes fortune-in { from { opacity: 0 } to { opacity: 1 } }
        .fortune-slip { animation: fortune-in 0.35s ease-out both }
        .fortune-again { animation: fortune-in 0.4s ease-out 1.3s both }
        @media (prefers-reduced-motion: reduce) { .fortune-ring, .fortune-point { animation: none } }
      `}</style>
    </div>
  );
}
