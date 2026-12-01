import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { eventState, useCalendar } from "../data";
import { useReorderCalendar } from "../../scareathonSeason";
import type { SeasonEvent } from "../../seasonEvents";

// Admins only, under the event's standings: the month as a grid of posters, to put the films
// on different nights. Drag a film onto another night, or tap one and then the other, and
// the two swap. Nothing changes for anyone until Save, which writes the new nights to the
// event's tab of the Google sheet (a film's theme, notes and watched ticks move with it).

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
// How far (px) a press has to move to be a drag and not a tap
const DRAG_START = 6;

type Drag = { from: number; over: number | null; x: number; y: number };

export default function MovieOrderPanel({ event, className = "" }: { event: SeasonEvent; className?: string }) {
  const [open, setOpen] = useState(false);
  const { calendarYear } = eventState();
  const { data, error } = useCalendar(open, event);
  const save = useReorderCalendar(event);
  // The new order as the nights the films are on now (order[0] is the film for the 1st);
  // null until something moves
  const [order, setOrder] = useState<number[] | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const press = useRef<{ night: number; x: number; y: number; dragged: boolean } | null>(null);

  const films = data?.data;
  const nights = order ?? Array.from({ length: event.lastDay }, (_, i) => i + 1);
  const filmOn = (night: number) => films?.[nights[night - 1]];
  const changed = nights.filter((from, i) => from !== i + 1).length;
  const firstWeekday = new Date(calendarYear, event.monthIndex, 1).getDay();

  const swap = (a: number, b: number) => {
    setPicked(null);
    if (a === b) return;
    save.reset();
    const next = [...nights];
    [next[a - 1], next[b - 1]] = [next[b - 1], next[a - 1]];
    setOrder(next);
  };

  const tap = (night: number) => {
    if (press.current?.dragged) return; // (the click at the end of a drag)
    if (picked === null) setPicked(night);
    else swap(picked, night);
  };

  const onMove = (e: React.PointerEvent) => {
    const start = press.current;
    if (!start || save.isPending) return;
    if (!start.dragged && Math.hypot(e.clientX - start.x, e.clientY - start.y) < DRAG_START) return;
    start.dragged = true;
    const under = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-movie-night]");
    setDrag({ from: start.night, over: under ? Number(under.dataset.movieNight) : null, x: e.clientX, y: e.clientY });
  };

  const endDrag = (drop: boolean) => {
    if (drop && drag?.over) swap(drag.from, drag.over);
    setDrag(null);
  };

  const submit = () => {
    if (!films) return;
    save.mutate(
      nights.map((day) => ({ day, title: films[day].title })),
      {
        // (by now the calendar has been read again)
        onSuccess: () => setOrder(null),
        onError: (failure) => {
          if (failure.message.startsWith("The calendar has changed")) setOrder(null);
        },
      }
    );
  };

  const shown = drag?.over ?? drag?.from ?? picked;
  const button = "rounded border border-orange-500/70 bg-orange-900/60 px-3 py-2 text-base text-orange-50 hover:bg-orange-800 disabled:opacity-50";

  return (
    <section className={`rounded-lg border border-orange-800/60 bg-gray-950/85 p-4 text-left font-sans tracking-normal text-orange-50 [text-shadow:none] ${className}`}>
      <button type="button" className="text-left text-lg font-bold text-orange-300" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
        {open ? "▾" : "▸"} Admin: rearrange the {event.name} movies
      </button>
      {open && !films && <p className="mt-3 text-sm text-orange-100/60">{error ? error.message : "Loading…"}</p>}
      {open && films && (
        <div className="mt-3">
          <p className="mb-2 text-sm text-orange-100/70">Drag a movie onto another night, or tap one and then the other, to swap them.</p>
          <div className="grid grid-cols-7 gap-1 text-center text-xs text-orange-100/60">
            {WEEKDAYS.map((weekday) => (
              <span key={weekday}>{weekday}</span>
            ))}
            {Array.from({ length: firstWeekday }, (_, i) => (
              <span key={`blank-${i}`} />
            ))}
            {nights.map((from, i) => {
              const night = i + 1;
              const film = films[from];
              const ring =
                drag?.over === night && drag.from !== night
                  ? "ring-2 ring-green-400"
                  : picked === night || drag?.from === night
                    ? "ring-2 ring-white"
                    : from !== night
                      ? "ring-2 ring-orange-400"
                      : "";
              return (
                <button
                  key={night}
                  type="button"
                  data-movie-night={night}
                  disabled={save.isPending}
                  title={film.title}
                  aria-label={`${event.monthName} ${night}: ${film.title}`}
                  aria-pressed={picked === night}
                  className={`relative aspect-[2/3] touch-none select-none overflow-hidden rounded-sm bg-[#2b3a4e] ${ring} ${drag?.from === night ? "opacity-40" : ""}`}
                  onPointerDown={(e) => {
                    if (e.button !== 0) return;
                    e.stopPropagation();
                    e.currentTarget.setPointerCapture(e.pointerId);
                    press.current = { night, x: e.clientX, y: e.clientY, dragged: false };
                  }}
                  onPointerMove={onMove}
                  onPointerUp={() => endDrag(true)}
                  onPointerCancel={() => endDrag(false)}
                  onLostPointerCapture={() => {
                    setDrag(null);
                    // (after the click that ends this press)
                    const ended = press.current;
                    window.setTimeout(() => {
                      if (press.current === ended) press.current = null;
                    });
                  }}
                  onClick={() => tap(night)}
                >
                  {film.lowResUrl ? (
                    <img src={film.lowResUrl.replace("/t/p/w342/", "/t/p/w154/")} alt="" draggable={false} className="absolute inset-0 h-full w-full object-cover" />
                  ) : (
                    <span className="absolute inset-x-0 bottom-0 top-4 break-words p-0.5 text-[9px] leading-tight">{film.title}</span>
                  )}
                  <span className="absolute left-0 top-0 bg-black/80 px-1 text-[11px] leading-4 text-white">{night}</span>
                </button>
              );
            })}
          </div>

          <p className="mt-2 min-h-[2.5rem] text-sm">
            {shown !== null && (
              <>
                <span className="text-orange-300">
                  {WEEKDAYS[(firstWeekday + shown - 1) % 7]} {shown}
                </span>{" "}
                · <span className="font-semibold">{filmOn(shown)?.title}</span>
                {filmOn(shown)?.theme && <span className="text-orange-100/60"> · {filmOn(shown)?.theme}</span>}
              </>
            )}
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={button} onClick={submit} disabled={changed === 0 || save.isPending}>
              {save.isPending ? "Saving…" : changed > 0 ? `✓ Save (${changed} moved)` : "✓ Save"}
            </button>
            <button
              type="button"
              className={button}
              onClick={() => {
                setOrder(null);
                setPicked(null);
              }}
              disabled={changed === 0 || save.isPending}
              aria-label="Put them all back"
              title="Put them all back"
            >
              ↺
            </button>
            {save.isSuccess && changed === 0 && <span className="text-sm text-green-400">Saved to the sheet and the site.</span>}
          </div>
          {save.error && <p className="mt-1 text-sm text-red-400">{save.error.message}</p>}
        </div>
      )}
      {drag &&
        createPortal(
          <div
            className="pointer-events-none fixed z-[9999] w-16 -translate-x-1/2 -translate-y-3/4 overflow-hidden rounded-sm bg-[#2b3a4e] shadow-xl"
            style={{ left: drag.x, top: drag.y, aspectRatio: "2 / 3" }}
          >
            {filmOn(drag.from)?.lowResUrl ? (
              <img src={filmOn(drag.from)?.lowResUrl?.replace("/t/p/w342/", "/t/p/w154/")} alt="" className="h-full w-full object-cover" />
            ) : (
              <span className="block p-1 text-[10px] leading-tight text-white">{filmOn(drag.from)?.title}</span>
            )}
          </div>,
          document.body
        )}
    </section>
  );
}
