import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { fetchWithAuth } from "../../fetchWithAuth";
import { serif } from "../style/theme.ts";
import { createGlass } from "./glass.ts";
import { kindOf, read, type Bar, type Reading } from "./reading.ts";
import { flashAt, teller, TELLER_MS, type TellerPhase } from "./signal.ts";
import type { Said } from "../things/SpokenLine.tsx";
import TellerSays, { wordFor, type Moment } from "./TellerSays.tsx";
import { hush, sayAnswer, wakeVoice } from "./voice.ts";
import { drawWords, fetchLetters, setWords } from "./words.ts";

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

// How the words come: up out of the deep of the fog, the answer first and her line after it, and
// down again when you've done with them. Both as [how far they've risen, how plain they are], by the
// seconds since the ball let go, and since they were sent back
const ease = (k: number) => 1 - (1 - Math.min(1, Math.max(0, k))) ** 3;
const risen = (since: number, from: number, takes: number, sinking: number | null, still: boolean): [number, number] => {
  const k = (since - from) / takes;
  if (sinking === null) return still ? [1, ease(since / 0.6)] : [ease(k), Math.min(1, Math.max(0, k * 2.2))];
  const down = Math.min(1, sinking / 0.75);
  return still ? [1, 1 - ease(sinking / 0.4)] : [ease(k) * (1 - down * down * 0.9), Math.min(1, Math.max(0, k * 2.2)) * (1 - down) ** 1.2];
};

const HELD: CSSProperties = { WebkitTouchCallout: "none", WebkitUserSelect: "none", userSelect: "none", touchAction: "none" };
const HINT = { after: 4000, lasts: 3200 };
const KEPT_WAITING = 12_000; // till she says so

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
  const glass = useRef<HTMLDivElement>(null); // the ball itself, drawn finely
  // (what's in it: the words, when it let go, and when they were sent back)
  const inside = useRef<{ reading: Reading | null; since: number; sunk: number | null }>({ reading: null, since: 0, sunk: null });
  const holding = useRef(false); // a finger's on the ball
  const turn = useRef(0); // each go at the ball has its number, so one that's over can't answer
  const asking = useRef<{ question: string; bar: Promise<Bar> }>({ question: "", bar: Promise.resolve(null) });

  // What she says for herself. Nothing more, this opening, once somebody's asked about doing themselves harm
  const [said, setSaid] = useState<Said>(null);
  const hushed = useRef(false);
  const say = useCallback((moment: Moment) => {
    if (hushed.current) return;
    teller.spoke = performance.now();
    setSaid(wordFor(moment));
  }, []);

  const go = useCallback((next: TellerPhase) => {
    teller.set(next);
    setPhase(next);
  }, []);

  // She wakes as the cupboard opens (the scene says when she has), and sleeps when you've gone. The
  // ball lets go by itself when it's full, after a breath
  useEffect(() => {
    teller.onAwake = () => {
      setPhase("ready");
      say("waking");
    };
    teller.onFull = () => {
      const mine = ++turn.current;
      holding.current = false;
      setPhase("brimming");
      const { question: asked, bar } = asking.current;
      void Promise.all([bar, new Promise((held) => window.setTimeout(held, TELLER_MS.breath))]).then(([drinks]) => {
        if (mine !== turn.current) return;
        const said = read(asked, drinks);
        const [title, line] = [said.title, said.line].map((text) => text.replace(/'/g, "’"));
        const answer = { ...said, title, line };
        teller.sure = answer.sure ? (answer.sure - 1) / 4 : 0.5;
        setReading(answer);
        inside.current = { reading: answer, since: performance.now(), sunk: null };
        go("telling");
        if (answer.kind !== "care") sayAnswer(title, line);
      });
    };
    const turns = turn;
    return () => {
      teller.onAwake = teller.onFull = null;
      turns.current += 1;
      teller.set("shut");
    };
  }, [go, say]);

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
      box.style.transform = `translate(${at.x - at.r}px, ${at.y - at.tall}px)`;
      box.style.width = `${at.r * 2}px`;
      box.style.height = `${at.tall * 2}px`;
      filled.current?.setAttribute("stroke-dashoffset", String(1 - teller.charge));
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, []);

  // The ball and what's in it
  useEffect(() => {
    const place = glass.current;
    if (!place) return;
    // (made here, not in the page: one whose drawing has been let go of can't be drawn on again)
    const canvas = document.createElement("canvas");
    canvas.style.cssText = "position: absolute; left: 0; bottom: 0; width: 100%; height: 100%; max-width: none; opacity: 0";
    place.append(canvas);
    const still = reducedMotion();
    // (made once it's known how big the ball will get. Where there's no drawing it finely, the scene's own
    // ball does, and the words are laid flat on it)
    let it: ReturnType<typeof createGlass> | undefined;
    let flat: CanvasRenderingContext2D | null = null;
    let frame = 0;
    let begun = 0;
    let last = performance.now();
    let spin = 0;
    let [stir, told, burn] = [0, 0, 0];
    let written = "";
    let faces = 0; // (counts up as letters come, and the words are set again)
    let lettered = "";
    let odd = false;
    const ruler = document.createElement("canvas");
    void fetchLetters("Not yet").catch(() => undefined);
    const draw = () => {
      frame = requestAnimationFrame(draw);
      const at = teller.ball;
      const now = performance.now();
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (at && teller.near > 0 && it === undefined) {
        it = createGlass(canvas, Math.min(1400, Math.ceil(teller.near * 2.06 * Math.min(window.devicePixelRatio || 1, 3))));
        flat = it ? null : canvas.getContext("2d");
      }
      if (!at || teller.phase === "shut" || teller.phase === "waking" || it?.lost()) {
        teller.fine = false;
        canvas.style.opacity = "0";
        begun = 0;
        return;
      }
      begun ||= now;
      const shown = still ? 1 : Math.min(1, (now - begun) / 350);
      canvas.style.opacity = String(shown);
      teller.fine = Boolean(it) && shown >= 1;

      const { reading: words, since: from, sunk } = inside.current; // (its apostrophes already turned: see onFull)
      const since = words ? (now - from) / 1000 : 99;
      const sinking = sunk === null ? null : (now - sunk) / 1000;
      const [c, telling] = [teller.charge, teller.phase === "telling"];
      const near = (value: number, to: number, rate: number) => value + (to - value) * (1 - Math.exp(-rate * dt));
      stir = c > stir ? c : near(stir, telling ? 0.12 : c, 2.6);
      told = still ? (telling ? 1 : 0) : near(told, telling && since > 0.15 ? 1 : 0, telling ? 5 : 2.5);
      burn = near(burn, telling ? 0.2 + teller.sure * 1.1 : c * 0.9, 6);
      if (!still) spin += dt * (0.16 + 5.2 * c * c + (telling ? 0.10 : 0));
      const [title, line] = words ? [risen(since, 0.16, 1.15, sinking, still), risen(since, 0.62, 1.15, sinking, still)] : ([[0, 0], [0, 0]] as [number, number][]);

      // (set again when there's something else to say, the ball's another size, or the letters have come)
      const key = words ? [words.title, words.line, Math.round(teller.near), faces].join("|") : "";
      if (words && words.title !== lettered) {
        lettered = words.title;
        void fetchLetters(words.title + words.line).then(() => (faces += 1), () => undefined);
      }
      if (words && key !== written && teller.near > 0) {
        written = key;
        const measure = ruler.getContext("2d");
        if (measure) {
          const setting = setWords(measure, words.title, words.line, teller.near);
          canvas.dataset.set = `${setting.answer.size.toFixed(0)}/${setting.line.size.toFixed(0)} ${setting.answer.lines.length}+${setting.line.lines.length}${setting.fits ? "" : " TOO BIG"}`;
          it?.write((ctx, across) => drawWords(ctx, across, setting, teller.near, ["#f00", "#0f0"]));
          if (flat) {
            canvas.width = canvas.height = 1024;
            drawWords(flat, 1024, setting, teller.near, ["#ffffff", "#e8e0ff"]);
          }
        }
      }
      if (flat) canvas.style.opacity = String(title[1]);
      // (at rest, with nothing in it, the fog's so slow that every other frame will do)
      odd = !odd;
      if (odd && shown >= 1 && c === 0 && stir < 0.01 && title[1] <= 0 && line[1] <= 0) return;
      it?.draw(at.r * 2, {
        time: still ? 4 : (now / 1000) % 3600,
        spin,
        stir: still ? stir * 0.6 : stir,
        told,
        burn,
        flash: still ? 0 : Math.max(telling ? flashAt(since) * 0.95 : 0, c > 0.9 ? (c - 0.9) * 3.5 : 0),
        away: Math.max(1.2, at.away),
        lean: [teller.lean.x, teller.lean.y],
        title,
        line,
      });
      canvas.dataset.grade = String(it?.grade() ?? "flat");
    };
    draw();
    return () => {
      cancelAnimationFrame(frame);
      teller.fine = false;
      it?.dispose();
      canvas.remove();
    };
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

  // Kept waiting, she says so: once, and not over somebody writing
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    if (waited || phase !== "ready" || writing) return;
    const speak = window.setTimeout(() => {
      setWaited(true);
      say("waiting");
    }, KEPT_WAITING);
    return () => window.clearTimeout(speak);
  }, [waited, phase, writing, say]);

  const hold = () => {
    if (teller.phase !== "ready") return;
    slip.current?.blur();
    setHint("done");
    setSaid(null);
    holding.current = true;
    const asked = question.trim();
    const kind = kindOf(asked);
    if (kind === "care") hushed.current = true;
    asking.current = { question: asked, bar: kind === "drink" ? theBar() : Promise.resolve(null) };
    go("charging");
  };
  // (sound can only be begun by a touch: the tap on her door, or whatever's the first here)
  useEffect(() => {
    const touches = ["pointerup", "touchend", "keydown"];
    touches.forEach((each) => window.addEventListener(each, wakeVoice));
    return () => {
      touches.forEach((each) => window.removeEventListener(each, wakeVoice));
      hush();
    };
  }, []);

  // A finger lifted too soon: the ball runs down, and nothing's said
  const letGo = useCallback(() => {
    if (!holding.current) return;
    holding.current = false;
    if (teller.phase !== "charging") return;
    go("ready");
    say("early");
  }, [go, say]);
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
    hush();
    turn.current += 1;
    setReading(null);
    inside.current.sunk = performance.now();
    setQuestion("");
    go("ready");
    if (Math.random() < 1 / 3) say("again");
  };

  const under = "calc(max(0.5rem, env(safe-area-inset-bottom)) + 3.6rem)";
  return (
    <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
      <div ref={over} className="absolute left-0 top-0" style={{ visibility: "hidden" }}>
        <div ref={glass} data-glass className="absolute inset-0 overflow-hidden" aria-hidden />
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
      </div>
      {/* (the same, for whoever's having the page read to them) */}
      <p className="sr-only" role="status">
        {phase === "telling" && reading ? `${reading.title}. ${reading.line}` : ""}
      </p>

      {/* (not with a phone's keyboard up: there's no room over her) */}
      <TellerSays said={room ? null : said} />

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
