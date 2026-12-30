// Between the station's passage and the Tiki Bar's page (src/pages/TikiBar), which is another page
// altogether: the light the passage ends in, kept over both while the one goes and the other comes. The
// walk ends with that light filling the picture (tikiPassage.ts), so this is only more of it: one flat colour, under
// the scene's own vignette, breathing a little in plain CSS (which the browser keeps moving by itself while the page is
// held up). The Tiki Bar's page takes it away once there's something under it to see; coming back,
// the station does. It takes no taps.

export const PASSAGE_LIGHT = "#ffb24d";

type Cover = { element: HTMLElement; since: number; giveUp: number; way: "in" | "out" };
let cover: Cover | null = null;

const drop = () => {
  if (!cover) return;
  window.clearTimeout(cover.giveUp);
  cover.element.remove();
  cover = null;
};

const STYLE = `
  @keyframes tiki-in { from { opacity: 0 } to { opacity: 1 } }
  .tiki-cover { position: fixed; inset: 0; z-index: 60; pointer-events: none; transition: opacity 0.6s ease-out;
    background: radial-gradient(ellipse at 50% 45%, transparent 55%, rgba(0,0,0,0.3) 82%, rgba(0,0,0,0.6) 100%), ${PASSAGE_LIGHT} }
  .tiki-cover-rise { animation: tiki-in 0.2s ease-in both }
  .tiki-cover > div { position: absolute; inset: 0; background: radial-gradient(ellipse at 50% 45%, rgba(255,236,190,0.6), rgba(255,220,150,0) 70%); animation: tiki-in 1.3s ease-in-out infinite alternate; will-change: opacity }
`;

// `way`: in to the bar, or out of it. `rise`: come up over what's there, not all at once
export function coverPassage(way: Cover["way"], rise = false) {
  drop();
  const element = document.createElement("div");
  element.className = `tiki-cover${rise ? " tiki-cover-rise" : ""}`;
  element.setAttribute("aria-hidden", "true");
  element.innerHTML = `<style>${STYLE}</style><div></div>`;
  document.body.appendChild(element);
  // (never left up over a page that didn't come)
  cover = { element, way, since: performance.now(), giveUp: window.setTimeout(uncoverPassage, 12_000) };
}

// How long it's been up, in milliseconds, or null if it isn't: you came some other way
export const passageCovered = (way: Cover["way"]) => (cover?.way === way ? performance.now() - cover.since : null);

// Fades off what's under it
export function uncoverPassage() {
  if (!cover) return;
  cover.element.style.animation = "none";
  cover.element.style.opacity = "0";
  window.clearTimeout(cover.giveUp);
  cover.giveUp = window.setTimeout(drop, 650);
}

// Gone at once: whoever it was for has left
export const dropPassageCover = (way: Cover["way"]) => {
  if (cover?.way === way) drop();
};
