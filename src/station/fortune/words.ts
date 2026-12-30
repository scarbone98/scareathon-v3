// The words in the ball, set for a round page: the answer as big as goes, and under it what she says of
// it. In Cormorant Upright (the SIL Open Font Licence), smooth and a little strange, and all of its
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

export type Setting = { answer: { size: number; lines: string[] }; line: { size: number; lines: string[] }; fits: boolean };

const LEAD = { answer: 1.02, line: 1.1 };
const GAP = 0.42; // between the two, by the answer's size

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
export function setWords(ctx: CanvasRenderingContext2D, answer: string, line: string, r: number): Setting {
  const reach = r * 0.87;
  let last: Setting | null = null;
  for (const anywhere of [false, true])
    for (let size = Math.min(r * 0.42, 80); size >= 19; size -= Math.max(0.5, size * 0.035)) {
      const small = Math.min(28, Math.max(18, Math.min(size * 0.56, r * 0.142)));
      for (const across of [1.5, 1.32, 1.62, 1.14]) {
        ctx.font = `600 ${size}px ${FACE}`;
        const big = balanced(ctx, answer, across * r, anywhere);
        if (!big) continue;
        const widths = big.map((each) => ctx.measureText(each).width);
        ctx.font = `600 ${small}px ${FACE}`;
        const under = balanced(ctx, line, Math.min(across, 1.36) * r, true) ?? [line];
        widths.push(...under.map((each) => ctx.measureText(each).width));
        const heights = [...big.map(() => size * LEAD.answer), ...under.map(() => small * LEAD.line)];
        const tall = heights.reduce((sum, each) => sum + each, 0) + size * GAP;
        // Every line's corners are in the round of it
        let y = -tall / 2;
        const inside = heights.every((h, i) => {
          if (i === big.length) y += size * GAP;
          const [top, foot] = [y + h * 0.12, y + h * 0.9];
          y += h;
          return Math.hypot(widths[i] / 2, Math.max(Math.abs(top), Math.abs(foot))) <= reach;
        });
        last = { answer: { size, lines: big }, line: { size: small, lines: under }, fits: inside };
        if (inside) return last;
      }
    }
  return last ?? { answer: { size: 17, lines: [answer] }, line: { size: 17, lines: [line] }, fits: false };
}

// Onto a square that's the ball's: the answer in one colour and her line in another
export function drawWords(ctx: CanvasRenderingContext2D, across: number, setting: Setting, r: number, colours: [string, string]) {
  const { answer, line } = setting;
  ctx.save();
  ctx.scale(across / (2 * r), across / (2 * r));
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  let y = r - (answer.lines.length * answer.size * LEAD.answer + answer.size * GAP + line.lines.length * line.size * LEAD.line) / 2;
  ctx.font = `600 ${answer.size}px ${FACE}`;
  ctx.fillStyle = colours[0];
  answer.lines.forEach((each) => {
    ctx.fillText(each, r, y + answer.size * 0.78);
    y += answer.size * LEAD.answer;
  });
  y += answer.size * GAP;
  ctx.font = `600 ${line.size}px ${FACE}`;
  ctx.fillStyle = colours[1];
  line.lines.forEach((each) => {
    ctx.fillText(each, r, y + line.size * 0.82);
    y += line.size * LEAD.line;
  });
  ctx.restore();
}
