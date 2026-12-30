// Between the station's passage and the Tiki Bar's page (src/pages/TikiBar), which is another page
// altogether: the station's last picture of the passage, kept over both while the one goes and the
// other comes. It keeps coming towards you, warms with the bar's light and then dims, in plain CSS, which
// the browser keeps moving by itself while the page is held up (see PetFrame, which does the same down the trap
// door). The Tiki Bar's page takes it away once there's something under it to see. It takes no taps.

type Cover = { element: HTMLElement; since: number; giveUp: number };
let cover: Cover | null = null;

const drop = () => {
  if (!cover) return;
  window.clearTimeout(cover.giveUp);
  cover.element.remove();
  cover = null;
};

const STYLE = `
  @keyframes tiki-on { from { transform: none } to { transform: scale(3.6) } }
  @keyframes tiki-warm { 0% { opacity: 0 } 45% { opacity: 0.75 } 100% { opacity: 1 } }
  @keyframes tiki-dim { from { opacity: 0 } to { opacity: 1 } }
  .tiki-cover { position: fixed; inset: 0; z-index: 60; overflow: hidden; pointer-events: none; background: #0f0906; transition: opacity 0.7s ease-out }
  .tiki-cover > * { position: absolute; inset: 0 }
  .tiki-cover-on { animation: tiki-on 3.2s cubic-bezier(0.3, 0.35, 0.7, 0.7) both; will-change: transform }
  .tiki-cover-on > * { position: absolute; inset: 0; width: 100%; height: 100% }
  .tiki-cover-warm { background: radial-gradient(ellipse at 52% 48%, rgba(255,176,84,0.75), rgba(224,112,34,0.3) 45%, rgba(90,36,8,0) 80%); animation: tiki-warm 1.9s ease-in both; will-change: opacity }
  .tiki-cover-dim { background: #0f0906; animation: tiki-dim 1.8s ease-in 1.4s both; will-change: opacity }
`;

// `picture`: the scene's canvas, just drawn on (it's empty again once the browser's shown it)
export function coverPassage(picture: HTMLCanvasElement) {
  drop();
  const element = document.createElement("div");
  element.className = "tiki-cover";
  element.setAttribute("aria-hidden", "true");
  element.innerHTML = `<style>${STYLE}</style><div class="tiki-cover-on"><div style="background: radial-gradient(ellipse at 50% 45%, transparent 55%, rgba(0,0,0,0.3) 82%, rgba(0,0,0,0.6) 100%)"></div></div><div class="tiki-cover-warm"></div><div class="tiki-cover-dim"></div>`;
  const copy = document.createElement("canvas");
  copy.width = picture.width;
  copy.height = picture.height;
  copy.getContext("2d")?.drawImage(picture, 0, 0);
  copy.style.imageRendering = "pixelated";
  element.querySelector(".tiki-cover-on")!.prepend(copy);
  document.body.appendChild(element);
  // (never left up over a page that didn't come)
  cover = { element, since: performance.now(), giveUp: window.setTimeout(uncoverPassage, 12_000) };
}

// How long it's been up, in milliseconds, or null if it isn't: you came some other way
export const passageCovered = () => (cover ? performance.now() - cover.since : null);

// Fades off what's under it
export function uncoverPassage() {
  if (!cover) return;
  cover.element.style.opacity = "0";
  window.clearTimeout(cover.giveUp);
  cover.giveUp = window.setTimeout(drop, 750);
}

// Gone at once: whoever it was for has left
export const dropPassageCover = drop;
