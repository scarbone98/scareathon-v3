import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import PixelArrow from "../../station/style/PixelArrow";
import { coverPassage, dropPassageCover, passageCovered, uncoverPassage } from "../../station/tikiCover";
import { usePetSave } from "../../station/things/PetSave";
import { useSession } from "../PictoBox/api";
import { useBar } from "./bar";

// The Tiki Bar: a small 3D bar (a Godot web build, github.com/Sclondon/TikiBar) with one
// set of cocktails on it, for everybody to see. The arcade's cartridge opens this same page in its cabinet. Point
// VITE_TIKI_BAR_URL at a local build to try one that isn't live yet.
const TIKI_BAR_URL = (import.meta.env.VITE_TIKI_BAR_URL as string | undefined) || "https://sclondon.github.io/TikiBar/build/index.html?v=bb90835";
const TIKI_BAR_ORIGIN = new URL(TIKI_BAR_URL).origin;

// Come to by the station's passage, the light it ends in is still over this page
// (station/tikiCover.ts). How long before the bar's own loading screen is better, and how long the game takes to
// draw what it's been told
const PASSAGE_LONGEST_MS = 3200;
const DRAWN_MS = 350;

// In the arcade's cabinet, whose own bar has the way out
const IN_CABINET = window.parent !== window;

// The game and the page talk in messages: see bar.ts. What's left of that in here is for a game from
// before there was one bar for everybody, which a browser may still have: it goes on as it did, with a
// list of your own on your account (server/routes/petSave.js). It can go once nobody has that game.
export default function TikiBarPage() {
  const navigate = useNavigate();
  // (through the station's little door: back out of it, to where you were stood)
  const came = useLocation().state as { fromStation?: boolean; byPassage?: boolean } | null;
  const fromStation = Boolean(came?.fromStation);
  const goBack = () => {
    if (!fromStation) return navigate("/station");
    if (!came?.byPassage || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return navigate(-1);
    if (passageCovered("out") !== null) return; // (on the way)
    // (up its passage again: into the light first)
    coverPassage("out", true);
    window.setTimeout(() => navigate(-1), 220);
  };
  const session = useSession();
  const frame = useRef<HTMLIFrameElement>(null);
  // (every change goes up at once: there are few, and you may leave straight after)
  const list = usePetSave(session, "tikibar", 0);
  const [answered, setAnswered] = useState(false);
  const bar = useBar(session, (message) => {
    frame.current?.contentWindow?.postMessage(message, TIKI_BAR_ORIGIN);
    // (the drinks are the last thing it waits for before it shows the bar)
    setAnswered(true);
  });
  // The passage's light fades off the bar, or if that's slow in coming, off the page the game loads behind
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    const been = passageCovered("in");
    if (been === null || !(answered || loaded)) return;
    const wait = window.setTimeout(uncoverPassage, answered ? DRAWN_MS : Math.max(PASSAGE_LONGEST_MS - been, 0));
    return () => window.clearTimeout(wait);
  }, [answered, loaded]);
  // (left before that: it's not for wherever you've gone. The path's asked as React puts a page up twice while developing)
  useEffect(() => () => void window.setTimeout(() => window.location.pathname !== "/tiki-bar" && dropPassageCover("in")), []);
  const who = session?.user.id ?? "";
  const whoNow = useRef(who);
  whoNow.current = who;
  const greeted = useRef(false);
  const turn = useRef(0);

  const answer = useCallback(async () => {
    const mine = ++turn.current;
    const said = await list.account().catch(() => ({ who: whoNow.current, save: null, failed: true }));
    // (asked again, or somebody signed in or out, since)
    if (mine === turn.current) frame.current?.contentWindow?.postMessage({ type: "TIKIBAR_ACCOUNT", ...said }, TIKI_BAR_ORIGIN);
  }, [list]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow || event.origin !== TIKI_BAR_ORIGIN) return;
      const data = event.data as { type?: unknown; who?: unknown; save?: unknown } | null;
      if (bar.hear(data)) return;
      if (data?.type === "TIKIBAR_HELLO") {
        greeted.current = true;
        void answer();
      } else if (data?.type === "TIKIBAR_SAVE" && data.save && typeof data.save === "object" && data.who && data.who === whoNow.current) {
        list.keep(data.save as Record<string, unknown>);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [answer, list, bar]);

  // Signed in or out while it's open (in another tab, say): the game is told whose list it is now
  useEffect(() => {
    if (greeted.current) void answer();
  }, [who, answer]);

  return (
    <div className="fixed inset-0 bg-black">
      <iframe ref={frame} title="Tiki Bar" src={TIKI_BAR_URL} onLoad={() => setLoaded(true)} allow="autoplay" className="absolute inset-0 h-full w-full border-0" />
      {!IN_CABINET && (
        <button
          type="button"
          onClick={goBack}
          aria-label="Back to the station"
          title="Back"
          className="absolute left-2 z-10 flex min-h-11 items-center p-1 opacity-80 transition hover:opacity-100 active:translate-y-px md:left-3"
          style={{ top: "max(0.5rem, env(safe-area-inset-top))" }}
        >
          <PixelArrow className="h-8 w-[3.3rem]" />
        </button>
      )}
    </div>
  );
}
