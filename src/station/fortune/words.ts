// The words in the ball, set for a round page: one phrase, as big as goes. In
// Cormorant Upright (the SIL Open Font Licence), smooth and a little strange, and all of its
// letters plain to read. It comes with her, not with the station, in pieces by alphabet, so only what's
// needed's fetched; what it hasn't got is the next face's along.
export const FACE = '"Cormorant Upright", "IM Fell English", Georgia, "Times New Roman", serif';
const FACE_SHEET = "https://fonts.googleapis.com/css2?family=Cormorant+Upright:wght@600&display=swap";
let sheet: Promise<unknown> | null = null;
// The letters for `text`, fetched if they haven't been
export async function fetchLetters(text: string) {
  sheet ??= new Promise((done) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = FACE_SHEET;
    link.onload = link.onerror = done;
    document.head.append(link);
  });
  await sheet;
  await document.fonts?.load(`600 40px "Cormorant Upright"`, text);
}

export type Setting = { size: number; lines: string[]; fits: boolean };

// By the letters' size: from line to line, a capital's height, and how far a "y" hangs down
const LEAD = 0.98;
const [CAPITAL, TAIL] = [0.63, 0.24];
// How far down the first line stands, for the whole to be in the middle by eye: from the top of its
// capitals to the foot of the last line, tails or no
const first = (size: number, lines: number) => (size * (CAPITAL - (lines - 1) * LEAD)) / 2;

function broken(ctx: CanvasRenderingContext2D, text: string, across: number, anywhere: boolean): string[] | null {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const more = line ? `${line} ${word}` : word;
    if (ctx.measureText(more).width <= across) {
      line = more;
      continue;
    }
    if (line) lines.push(line);
    line = word;
    if (ctx.measureText(word).width <= across) continue;
    if (!anywhere) return null;
    // (a word too long for any line: broken where it must be, with a hyphen)
    line = "";
    for (const letter of word) {
      if (line && ctx.measureText(`${line}${letter}-`).width > across) {
        lines.push(`${line}-`);
        line = "";
      }
      line += letter;
    }
  }
  if (line) lines.push(line);
  return lines;
}
// (as narrow as it can be in as few lines, so no word's left on a line by itself)
function balanced(ctx: CanvasRenderingContext2D, text: string, across: number, anywhere: boolean) {
  let best = broken(ctx, text, across, anywhere);
  for (let narrower = across * 0.96; best && best.length > 1 && narrower > across * 0.45; narrower *= 0.96) {
    const next = broken(ctx, text, narrower, false);
    if (!next || next.length > best.length) break;
    best = next;
  }
  return best;
}

// `r`: how far across half the ball is on the page, in its pixels. Sizes are in them too
export function setWords(ctx: CanvasRenderingContext2D, phrase: string, r: number): Setting {
  const reach = r * 0.84;
  let last: Setting = { size: 19, lines: [phrase], fits: false };
  for (const anywhere of [false, true])
    for (let size = Math.min(r * 0.54, 130); size >= 19; size -= Math.max(0.5, size * 0.035)) {
      ctx.font = `600 ${size}px ${FACE}`;
      for (const across of [1.5, 1.32, 1.62, 1.14]) {
        const lines = balanced(ctx, phrase, across * r, anywhere);
        if (!lines) continue;
        // Every line's corners are in the round of it
        const fits = lines.every((each, i) => {
          const y = first(size, lines.length) + i * size * LEAD;
          return Math.hypot(ctx.measureText(each).width / 2, Math.max(Math.abs(y - size * CAPITAL), Math.abs(y + size * TAIL))) <= reach;
        });
        last = { size, lines, fits };
        if (fits) return last;
      }
    }
  return last;
}

// Onto a square that's the ball's, in white
export function drawWords(ctx: CanvasRenderingContext2D, across: number, { size, lines }: Setting, r: number) {
  ctx.save();
  ctx.scale(across / (2 * r), across / (2 * r));
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.font = `600 ${size}px ${FACE}`;
  ctx.fillStyle = "#fff";
  lines.forEach((each, i) => ctx.fillText(each, r, r + first(size, lines.length) + i * size * LEAD));
  ctx.restore();
}
