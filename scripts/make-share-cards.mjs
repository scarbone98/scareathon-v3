// The picture a shared link to a game shows in a message: public/share/games/<film>.jpg, 1200x630,
// cut from the game's preview film at the frame its cartridge still came from (the still itself is
// too small). A portrait film gives three moments side by side. A game without a card here falls
// back to its still (see shareCardPages in vite.config.ts).
//
//   npm run share:cards                 the games that have no card yet
//   npm run share:cards -- Wormrider    these again (names as in public/game-recordings)
//
// ffmpeg: on the PATH, or its path in FFMPEG. Films not in public/ come from VITE_SUPABASE_URL.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const FFMPEG = process.env.FFMPEG ?? "ffmpeg";
const root = fileURLToPath(new URL("../", import.meta.url));
const recordings = join(root, "public/game-recordings");
const out = join(root, "public/share/games");
const temp = mkdtempSync(join(tmpdir(), "share-cards-"));
mkdirSync(out, { recursive: true });

// A better moment than the still's, in seconds (Lounge's still is a menu with its old name on it)
const AT = { ScenicRoute: 31.4 };
// Portrait films that never leave one menu: it stands once, over a blurred copy of itself
const ONE_SCREEN = new Set(["CryptClash", "8BitEvilReturnsMenu"]);

const ffmpeg = (...args) => {
  const run = spawnSync(FFMPEG, ["-hide_banner", "-nostdin", "-y", ...args], { encoding: "utf8", maxBuffer: 1 << 28 });
  if (run.error) throw run.error;
  return run;
};

const source = readFileSync(join(root, "src/pages/Arcade/games.tsx"), "utf8");
const films = [...new Set([...source.matchAll(/videoUrl:.*?([A-Za-z0-9_]+)\.mp4/g)].map((match) => match[1]))];
const asked = process.argv.slice(2);

for (const name of asked.length ? asked : films) {
  const card = join(out, `${name}.jpg`);
  if (!asked.length && existsSync(card)) continue;
  const still = join(recordings, "stills", `${name}.jpg`);
  let film = join(recordings, `${name}.mp4`);
  if (!existsSync(film)) {
    const url = `${(process.env.VITE_SUPABASE_URL ?? "").replace(/\/+$/, "")}/storage/v1/object/public/game-recordings/${name}.mp4`;
    const response = await fetch(url).catch(() => null);
    if (!response?.ok) {
      console.log(`no film     ${name} (its still is used)`);
      continue;
    }
    film = join(temp, `${name}.mp4`);
    writeFileSync(film, Buffer.from(await response.arrayBuffer()));
  }
  const info = ffmpeg("-i", film).stderr;
  const [, width, height] = info.match(/Video:.*?(\d{3,4})x(\d{3,4})/).map(Number);
  const [, h, m, s] = info.match(/Duration: (\d+):(\d+):([\d.]+)/).map(Number);
  const length = h * 3600 + m * 60 + s;

  // Which frame the still is: the one it differs least from
  const compared = ffmpeg(
    "-i", film, "-loop", "1", "-i", still, "-lavfi",
    "[0:v]scale=276:156,format=gray[a];[1:v]scale=276:156,format=gray[b];[a][b]psnr=shortest=1:stats_file=-",
    "-f", "null", "-"
  ).stdout.trim().split("\n");
  let best = { frame: 0, score: -1 };
  compared.forEach((line, frame) => {
    const value = line.match(/psnr_avg:(\S+)/)?.[1];
    const score = value === "inf" ? 999 : Number(value);
    if (score > best.score) best = { frame, score };
  });
  // Nothing like it (the film was made again since): the middle
  const at = AT[name] ?? (best.score < 25 ? length / 2 : (best.frame / compared.length) * length);

  if (width >= height) {
    ffmpeg("-ss", String(at), "-i", film, "-frames:v", "1", "-vf", "scale=1200:630:force_original_aspect_ratio=increase:flags=lanczos,crop=1200:630", "-q:v", "3", card);
  } else if (ONE_SCREEN.has(name)) {
    ffmpeg(
      "-ss", String(at), "-i", film, "-frames:v", "1", "-filter_complex",
      "split[a][b];[a]scale=1200:630:force_original_aspect_ratio=increase,crop=1200:630,gblur=sigma=40[back];[b]scale=-2:630:flags=lanczos[front];[back][front]overlay=(W-w)/2:0",
      "-q:v", "3", card
    );
  } else {
    const third = length / 3;
    const times = [(at + third) % length, at, (at + 2 * third) % length];
    ffmpeg(
      ...times.flatMap((time) => ["-ss", String(Math.min(time, length - 0.2)), "-i", film]),
      "-filter_complex",
      `${times.map((_, i) => `[${i}:v]trim=end_frame=1,scale=400:630:force_original_aspect_ratio=increase:flags=lanczos,crop=400:630,setsar=1[v${i}]`).join(";")};[v0][v1][v2]hstack=inputs=3`,
      "-frames:v", "1", "-q:v", "3", card
    );
  }
  console.log(`${existsSync(card) ? "wrote " : "FAILED"}      ${name}  ${width}x${height} at ${at.toFixed(1)}s (match ${best.score.toFixed(0)})`);
}
