# Wayside Station: context for working on it

Wayside Station is the new front end of the site: one 3D, Inscryption-style train platform at `/station`,
live at **waysidestation.com**. It replaces the classic Scareathon pages (still served at scareathon.rip from
the same build) and will become the only UI once scareathon.rip redirects here.

- Design doc (living, with the switch-over checklist): the Claude Doc "Wayside Station: 3D Site Design",
  https://claude.ai/artifact/KyAfrBzcbkaCVmQzBs5apB
- Code: `src/station/`, plus the arcade it embeds (`src/pages/ArcadeV2/`, `src/pages/Arcade/games.tsx`).

## Direction (set by the owner; keep to it)

- **One UI only.** Everything lives on objects in the scene: papers on the board, flyers, the scoreboard,
  the ticket window. No side panels, and nothing links back to the classic pages. Internal links rendered
  inside the station are caught and mapped onto objects (`stationPlaceFor` / `keepInStation` in `page.tsx`).
- **The arcade stop is the real CartridgeArcade** (`withRoom={false}`), not a copy.
- **Phones first**, desktop also works. On a phone the object sits in the top of the screen and a card below
  holds what it offers (`HeldCard`); on desktop things are used in place or open in a `Sheet`.
- **Pixel look, readable text.** The scene is drawn at a fixed 640 rows and scaled up pixelated; anything you
  read is crisp HTML laid into the scene.
- **Back** is the pixel arrow, always bottom left (at the arcade: the power key on its terminal).
- When the owner says "push", merge to `main` and push (see Deploying).

## The place

Left to right along the back wall: end of the platform (railing, backless bench, scenic view) · lockers
(your wardrobe; your locker's door opens when you arrive) with an aquarium on top and a four-faced bracket clock (`stationClock.ts`) · a small cartridge rack ·
the arcade cabinet (ARCADE sign, scoreboard above; a trap door in the floor before it) · the bulletin board (home) under the WAYSIDE STATION
sign · the Scareathon poster and a flyer stand · the pigeonhole inbox · the settings register on a lectern.
A side wall on the right holds the ticket counter (sign in / item shop). Track side: stone arches, rails,
fields, a moon, an empty train passing now and then.

Four views on every screen: front (board), right (pigeonholes, counter), back (tracks), left (platform end,
lockers, arcade). Swipe to turn (desktop: side arrows); tap an object to walk to it.

The flyer stand has two cupboards, their doors a matching pair in the stand's own wood with one plain thing carved on each
(`buildCupboardDoor` in `StationScene.tsx`), and drawers over them that pull out. The left one, a tiki, is the way into the Tiki Bar:
tapped, it swings open on a bamboo passage (`tikiPassage.ts`) and the camera goes in, down it and round its bend at an even pace, 3.1 s, till the light at its far end fills the picture
(`buildTikiDoor`, `goThrough`; `goToTikiBar` in `page.tsx`; the Station directory has a button that goes straight there). Only then does
the page change to `/tiki-bar` (starting the game holds everything up), with more of that light over it: one flat colour, `PASSAGE_LIGHT`, breathing in plain CSS
(`tikiCover.ts`, on the document's body, outside React; never a still of the scene: the user on the one it had, "Why does it stop and then just zoom into the corner"). That page fades it off once it has sent the game the drinks (the game has no "ready" message; that's the last thing it waits
for), or after 3.2 s off the game's own loading totem. Coming back, by that page's arrow or the browser's, is out of the same light and backwards up the passage to the
flyer stand (`?at=events`, with `outOf` in the history's state), without the train. Reduced motion: a short fade each way, no trip.
**No hole is cut for the passage**: it's drawn first (render order -20), then its doorway into the depth buffer only, so the cupboard's
back and the wall lose to it inside the doorway and cover it everywhere else; once the camera's through, only layer 1 (the passage) is
drawn. So all its parts must be drawn as solid (`transparent: false`; the glows and the light the far end is lost in set their own blending), and nothing else in the station may have a
render order below -20. Its light is baked into corner colours; it isn't drawn at all while the door is shut. The rattan door it had before is in `retired/rattanDoor.ts`.

The right one, a crystal ball, opens on a fortune teller the size of a doll, asleep at her table till then
(`?at=events&open=teller`; tapped from anywhere; a button in the Station directory). Her look is `art/station/teller_concept.jpg`:
a violet hood, a beaded veil over nothing but dark and two tall eyes. The camera's square on to her and level.

- **Asking**: write on the slip, or only think it, and hold a finger on the ball. (If nobody has for 4 s a hand points up at
  the ball, once.) It charges for 3 s while she makes four hand signs, drawn from a dozen; full, it lets go by itself, and what she says comes up in the
  ball and stays till you ask again or leave. Lift your finger early and it runs down, with nothing said.
- **Answers** (`reading.ts`): one phrase, with nothing under it (the user: "The fortunes should not have a subtitle"), so each must stand alone. Yes, no or
  not yet, worded by how sure she is ("Yes, just barely" to "Without a doubt"; the ball's edge burns brighter too), one of your options, a time, a
  drink that's on the Tiki Bar (`/tiki-bar/drinks`), or something general. Plain dice; nothing sent or kept. A question that plainly
  speaks of suicide or self-harm is caught before all of those and only ever gets one vague, kind phrase; talk of dying in general gets a fortune.
- **What she says** for herself, in the ticketmaster's manner (`TellerSays.tsx`; the lettering is `things/SpokenLine.tsx`, which he and his shop use
  too): a line when she wakes, one if you let go early, one time in three that you ask again, and one after 12 s of waiting, once an opening. Nothing while
  the ball's filling or read, and nothing more that opening once a question's spoken of self-harm.
- **Her voice** (`voice.ts`): seven mumbled syllables, as Sirocco's characters have, chattering along with her letters, and lower and echoing under an
  answer. Synthesised by `art/station/voice/render_voices.py` (a copy of Sirocco's, with its cast kept to measure her against) into
  `public/sounds/FortuneTeller.wav` (82 KB, fetched at the first touch). A browser lets nothing sound till it's touched, so the tap on her door is what
  starts it (`wakeVoice`, from `onPart` in `page.tsx`: it must stay in the tap itself); come straight to her and she's silent till the first touch.
- **Code** in `src/station/fortune/`: `FortuneTeller.tsx` is what's laid over the scene, `teller.ts` is she herself and where the camera
  stands, `hands.ts` picks what her hands do, `glass.ts` is the inside of the ball, `words.ts` sets the words for it, `signal.ts` is the
  turn the scene and the page share. The scene winds the charge; the page decides the answer.
- **The ball** is a picture of its own over the scene, as fine as the screen (the scene's drawn small and scaled up): one shader steps through fog read
  from a small tiling noise, 14 steps down to 7 if the phone's slow, with stars at three depths, the words stood in the fog, and glass over it.
  Nothing of hers may pass in front of it. Its canvas is never made another size: Safari stops showing a WebGL canvas that is. Where it can't be
  drawn, the scene's own simple ball shows, with the words flat on it. The words are in Cormorant Upright (SIL Open Font Licence), fetched with her.
- **Model**: `art/station/build_teller.py` -> `teller.blend` and `public/models/FortuneTeller.glb` (1.8 MB), fetched on coming up to the
  stand. Her hands are a puppet's: carved pieces, one bone each, nothing that bends. Her clips are keyed in Blender in two sets played one over the other:
  the rest of her, and her arms (`HANDS`: a dozen signs, three ways to let go, five things to do while she waits). Every sign starts and
  ends with her hands up either side of the ball, so any can follow any. A new one is an entry in `SIGNS`; `hands.ts` finds it by its name.
  Her sleeves fall back when her arms are up, which keeps them out of her hair. The light's baked into two pictures, the candle's and the ball's,
  mixed as it charges, and drawn unlit: one more real lamp makes three.js compile every lit material in the station again. If she can't be fetched the
  cupboard opens empty. The first one, with a face, is in `art/station/retired/`; the brain in a jar that was there before her in
  `src/station/retired/brainJar.ts`.
- **Drawing order**: solid things, the glow of her eyes, the veil (see-through, no depth), then the ball's glow and the motes; the ball itself over all of it. Glow planes
  need `depthTest: false`, or whatever they reach into cuts an edge in them.

Small interactions: tap a ceiling lamp and it flickers; leaves, stubs and paper scraps are strewn fresh
each visit and move when tapped or swept; at the arcade, the little terminal answers taps, holding the wire
vent shows NO SIGNAL bars, shaking the phone rocks the machine, drops dust and crashes it.

## How it works

| Piece | Where | Notes |
| --- | --- | --- |
| State | `page.tsx` | Search params: `?at=<stop>`, `?open=<thing>`, `?face=<heading>`. One route, no remounts. |
| Stops and views | `stops.ts` | Camera poses, which heading each stop belongs to, framing rules (`fit`, `fitHeight`, `snug`, `seat`). |
| Scene | `StationScene.tsx` | three.js + gsap. Builders per object, lighting, input, the arrival train, litter, lamps. |
| Readable surfaces | `StationScene.tsx` (`SURFACES`) | HTML placed with CSS3DRenderer over painted stand-ins. **HTML always draws over WebGL**, so a surface must be hidden wherever something could stand in front of it (`hiddenAt`, and all of them while aboard the train). |
| Board papers | `board/BoardPapers.tsx` | Welcome, arcade post, event post, news. |
| Object contents | `things/` | Scoreboard + calendar, flyers + poster, kiosk (sign in), belongings (shop, wardrobe, inbox, settings). |
| Arcade hand-over | `page.tsx`, `slotDressing.ts` | Tap the arcade: the camera walks up while cartridges fly from the wall rack into a row; at 1.05 s the real arcade (transparent canvas) fades in over the station's cabinet, which it matches part for part. The arcade reports where its cabinet lands (`onFramed`) so the station's camera ends exactly there. |
| Arcade preload | `page.tsx` | The arcade is built hidden while the arrival train stands at the platform (or after 3.5 s idle), then paused. It draws one warm-up frame so its first real frame doesn't stall. Hidden, it must take **no touches** (`visibility: hidden`), or its terminal card swallows taps and swipes below it. |
| The two creatures | `PetFrame.tsx`, `page.tsx`, `things/PetItems.tsx`, `server/routes/petItems.js` | A trap door in the platform (front left of the arcade, one floor slab: `HATCH` in `stops.ts`) goes down a brick shaft to the cellar, which is the Cryptlins game; an aquarium on top of the lockers is the Pocket Aquarium game. Stops `cellar` and `tank`. Each game is a web build in a frame. Starting one holds the page up for seconds (the scene can't draw meanwhile), so it is only started once the camera is in its place and the scene is held still (`paused`), under a cover that is plain CSS animation and so keeps moving by itself: down the trap door the scene's last picture of the shaft is grown towards you and darkened (`station-sinking`, `pet-dark`), at the aquarium bubbles rise over the station's tank. When the game posts `<PREFIX>_READY` it is faded in; once started it stays up for the visit (dropped when an arcade game is played). The dive goes over to the hatch, straight above its hole, then down (`goTo`); the fields' ground sheet under the platform is cut where the shaft passes. `VITE_CRYPTLINS_URL` / `VITE_POCKET_AQUARIUM_URL` point at a build served from your own machine while working on one. The page hands each game its stock (`<PREFIX>_STOCK`, from `/pet-items`) and tells it when it's in front (`_SHOW` / `_HIDE`); the game reports what it uses up (`_USED`). The supplies are sold in the item shop, a tab for each creature; the catalogues are `server/shared/pets/*.js` (ids are the games' own). The floor's top is a `ShapeGeometry` with a hole under the lid, mapped to carry on the block's slabs. |
| Arrival | `StationScene.tsx` (`arrival`), `page.tsx` | A carriage rides in with you aboard, waits with its doors shut until the cabinet has loaded and the arcade is built, opens, and you step off. Skipped for deep links with `?at=`. |
| Agent keys | `server/utils/agentTokens.js`, `agent-cli/` | Settings > Agent keys makes a `wsa_` key for the `wayside` CLI. The auth hook sends those keys to `authenticateAgent`: allowlisted routes only (calendar, own season, mark/unmark watched for nights that have come, Scareboard), never admin. |
| Data | `data.ts` | react-query with the classic pages' query keys, `fetchWithAuth`, the Supabase session. |

## Seasons and events

- **Two film events.** Scareathon: a horror film every night of October. Christmathon: a Christmas film every
  night from December 1 to Christmas Day. Both are listed in `src/seasonEvents.ts` (front end) and
  `EVENTS` in `server/utils/scareathon.js` (server); keep the two lists the same.
- **Which one the station shows**: `featuredEvent()`: Christmathon from November 1 to December 31 (counting down
  through November, "that's a wrap" after Christmas), Scareathon the rest of the year. `eventState()` in
  `data.ts` gives the featured event and whether it's live or over. The flyers, the calendar flyer, the
  board's event post, the poster and the scoreboard all follow it; in November and December the scoreboard
  keeps a SCAREATHON key too.
- **Calendars** are tabs of the Google sheet: `Calendar-<year>` (October) and `Christmathon-<year>`
  (December 1 to 25). `server/scripts/create-christmathon-2026.mjs` makes the 2026 tab from
  `christmathon-2026.csv` (run it without `--create` first to check the list). A blank `lowResUrl` (poster)
  cell is filled from TMDB by the server (`loadCalendarWithPosters`), so a tab made without posters still shows them.
- **Rearranging the films**: admins get a poster grid under the event's standings (`things/MovieOrderPanel.tsx`);
  dragging or tapping swaps two nights. Save (`PUT /scareathon/admin/calendar-order`, `reorderCalendar`) writes only
  the tab's `day` column, so the sheet's rows can end up out of date order (the site doesn't mind). Watches are
  stored by night, so it moves them with their films; changing `day` by hand in the sheet does not.
- **Decorations** come down and go up by month (Eastern time): Halloween in October (`halloween.ts`), autumn
  from November 1 to the day before Thanksgiving (`autumn.ts`), Christmas from Thanksgiving to December 31
  (`christmas.ts`; the snow outside too). `stationSeason()` in `halloween.ts` decides; `?season=` overrides it. Each is one file plus lines marked
  HALLOWEEN / AUTUMN / CHRISTMAS in `StationScene.tsx`.

### Decision: one set of tables, an event column (2026-11-10, Claude's pick)

- **What**: Christmathon watches and points go in the Scareathon's tables (`scareathon_watches`,
  `scareathon_points`) with an `event` column (`'scareathon'` by default, so every older row stays
  Scareathon). Every event route takes `?event=christmathon`; without it they answer for the Scareathon as before,
  so the classic pages and agent keys keep working unchanged.
- **Why**: the season is the year, so a December watch would otherwise count towards that year's October
  standings. A discriminator column is the usual way to keep several kinds of the same record in one table
  (single-table inheritance); the scoring, ranking, caching and admin code is all shared.
- **Alternatives**: separate `christmathon_*` tables (every query and admin route duplicated); encoding the
  event in the season number (hidden meaning in an integer, and it breaks the year pickers).
- Migration `20261110_add_christmathon.sql` runs at every server start, after the 20260930 one, and is safe to run
  again: the watches' key becomes (user, event, season, day), and automatic awards land once per event.

### Decision: the Christmas props are Blender models (2026-11-22)

- **What**: the tree, garland, bows, poinsettias, nutcrackers, candles, candy canes and the small novelties are models,
  built by `art/station/build_christmas.py` (Blender 4.3, headless; it saves `christmas.blend` and the four-side
  look sheets in `art/station/look/`) into one file, `public/models/Christmas.glb` (about 1.4 MB, 28k triangles).
  `christmas.ts` loads it once, places copies by object name, and makes only what moves itself: the bulbs
  (twinkling, blinking, and a chase along the railing), the candle flames, the star's glow and the paper
  snowflakes. Colour is in vertex colours on one shared material (one shader program), plus a `Glow` material.
  `christmasMeta.ts` is a copy of `art/station/christmas_meta.json` (where the tree's lights, each swag's bulbs
  and the candle wicks go); copy it again after rebuilding the models.
- **Why**: the user's rule for all their games is models in Blender, not meshes built in code, so they can open
  and edit them; and the user asked for nicer props (2026-11-22).
- **Alternatives**: the code-built sprays of fir and cones the first Christmas dressing used (kept only for the
  two wreaths); one file per prop (more requests, nothing gained).

### The second set of Christmas models, and the four-faced clock (2026-12-01)

- **The user's list, in their words**: the overhead lights "should switch between red and green"; "Theres too much
  on the ticket counter it clips the merchants hands"; the poinsettias "are ugly and have floating bits and look to
  simple"; "the candy canes are clipping into the wall"; "there should be another nutcracker to the left of the
  arcade"; "the wreaths on the walls shouldnt clip things"; "the garland needs color changing blinky lights (check
  game common)"; "cutout snowflakes hanging from the ceiling"; "a big snowglobe on top of the locker", "a snow man to
  the right of the bulletin board, and one outside you can see from the bench view"; "The arcade, christmathon, and
  wayside station signs should have be replaced with wintery versions"; "The Christmas tree needs to be bigger and
  taller, and the clock needs a 4 faced design with a decorative ribbon on top of it"; "The light pole on the reverse
  side should also be wrapped in garland". No concept art was asked for.
- **Claude's picks**: 5 s in each lamp colour and 2 s to change, neighbours opposite, a tap in season swaps that lamp
  to the other colour; only the little tree and the candy jar stay on the counter; GameCommon's king by the arcade and
  its soldiers at the counter; a tree 2.8 m tall (it was 2.05; taller than that its star is in front of the clock);
  the conductor and top-hat snowmen; how the signs look; **the clock is up all year, its ribbon only at Christmas**.
- **Models**: `art/station/build_winter.py` (it saves `winter.blend`, the painted pictures and `winter_meta.json`)
  makes `ChristmasWinter.glb` (about 3.7 MB) and `StationClock.glb`. Colour is in painted pictures; the tall tree and the lamp post's
  garland are coloured by the point, like the first set's firs. Copy `winter_meta.json`'s numbers into
  `WINTER_META` in `christmasMeta.ts` after a rebuild. The nutcrackers' picture is baked from GameCommon's:
  its shader adds each part's colour in the game, and parts of different colours share the same spots in it.
- **Lights** (`christmasLights.ts`): GameCommon's `christmas-lights` brought to three.js. Every string is one set
  of copies in three draws with two small shaders, animated from the time alone. The old bulbs never changed colour,
  and on the walls only one in three blinked. With reduced motion they stay lit in one colour.
- **The paper snowflakes swing as you turn**: "The snowflakes need to react to the room turning likw the halloween
  streamers did" (the user, 2026-12-01). They use the streamers' own motion, moved unchanged into `swing.ts`: a
  pendulum pushed by how far the camera's yaw turned each frame (a jump of half a radian or more doesn't count), each
  by one of three amounts, towards +x for a turn that adds to the yaw. Each swings with its thread from the canopy.
  Reduced motion: turning doesn't set them off. Claude's picks: they swing exactly along x (the streamers' lines lean
  a little off that); each one's furthest swing (62 to 74 degrees) keeps it 5 cm off the canopy; the streamers' swing
  when a finger is dragged across them wasn't asked for, so it isn't on the snowflakes.
- **The board's papers are HTML, drawn over everything in the scene.** Anything standing before the board must stay
  below or beside them as seen on the screen, or they cut it off: that's what clipped the candy canes.
- **A phone's hub camera stands back at about z 2.7**, not at `HUB.pos`. Place things that must not cover something
  else on the screen by projecting them with the real camera once it has stopped moving.
- A garland swag runs along its own +x: turned `Math.PI / 2` it runs towards -z, so hang it from its +z end (the
  railing's was hung backwards). Check clipping on the triangles, not by eye: that, needles in the canopy, bows
  in the walls and a rope sunk into the lamp post all passed the pictures.
- **Retired, kept**: the old clock and paper snowflake in `src/station/retired/`; the old tree, poinsettia,
  nutcracker and small globe are still in `Christmas.glb`, unused, as are the snowman and gingerbread man off the counter (the bench's gingerbread man is still up).

## Running and testing locally

- Dev server with real data: `VITE_BASE_URL=https://scareathon-v3-production.up.railway.app npm run dev`,
  then http://localhost:5173/station. (The API's CORS list includes localhost:5173.)
- Checks: `npx tsc -b` (the real build's type check, catches unused imports) and `npx eslint src/station src/pages/ArcadeV2`.
- Screenshots/flows: playwright-core driving the headless shell in `~/AppData/Local/ms-playwright/chromium_headless_shell-*`
  with `--enable-unsafe-swiftshader --use-angle=swiftshader`. A normal Chrome tab in the background freezes
  requestAnimationFrame. Swiftshader is slow (seconds per frame on desktop sizes), so judge timing on a real phone.
- Signed-in views can be tested by seeding a fake Supabase session in localStorage (`sb-<project ref>-auth-token`)
  and fulfilling API calls with `page.route`.

## Deploying

- Vercel builds `main` for both domains. `vercel.json`: waysidestation.com hosts redirect `/` to `/station`
  and classic paths (`/profile/shop`, `/inbox`, `/scareboard`, `/arcade?game=X`...) to their station objects.
- **Vercel's plan caps deployments per day** (hit on 30 Sep 2026: "Deployment rate limited — retry in 24 hours").
  Every pushed branch deploys, so push `main` only and batch changes.
- The API (Railway, `server/`) must list every live origin in its CORS allowlist (`server/index.js`).
  Missing waysidestation.com once broke all data on phones ("LOAD FAILED").
- The in-site games (`/horde-rush`, `/wayside-fury`, `/frog-ball`, ...) and `/reset-password` are classic routes the station
  still uses. They must survive when the classic site is removed (see the design doc's Switch-over plan).

## Link previews (the picture in a message)

- The user, 2026-12-29: the picture "shouldnt reference scareathon or haunted, needs to reflect thr vibe of the
  website more", and should change with "the page / game I'm sending". The plain one is a picture composed in the
  station's own scene (`public/share/station.jpg`): a hanging name sign, the train in, a low moon, no notice board. To
  take it again, `git apply art/station/share_picture.patch` (never commit that), open `?season=none&hour=18.4&weather=clear`
  at 1200x630, set `window.__shot = {pos:[0.3,1.65,1.4],look:[-5,1.8,0.1],fov:57,train:-5.9,sign:[-3.2,3.2,0.35,2.5],moon:[-75,14,2]}`; the old `og-image.png` is retired, kept.
- Apps read only a page's `<head>`, never its code. The build writes a copy of `index.html` per game and place
  (`share/pages.ts`, from `games.tsx`), and `middleware.ts` serves it by address (`share/links.ts`: places,
  and the in-site games' own addresses). Static copies, not a function per request (Claude's pick): nothing to
  run or fail, and a name with no copy falls through to the ordinary page.
- A new or re-recorded game: `npm run share:cards -- <FilmName>` cuts its 1200x630 card from its film. Without one
  its small still is used. The plugged-in game is already in the address bar, so that is the link to send.

## Gotchas

- Files are CRLF on disk; scripted edits must match line endings.
- Desktop-only games (`availableOnMobile: false`) aren't in the arcade on phones. Anything that picks a game
  for the arcade (the platform preview) must pick from the same filtered list, or the arcade falls back to Shuffle.
- `useNavigatorContext` throws without its provider; the station and arcade both call it.
- Supabase sessions are per origin: moving domains signs everyone out once.
- iOS Safari: motion access needs `DeviceMotionEvent.requestPermission()` from a click; no vibration API.
