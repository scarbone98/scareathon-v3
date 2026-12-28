// The arcade's game list and the plumbing shared by every arcade page:
// score submission, guest-score events, and the mobile check. Add a game here
// once and it shows up in both /arcade and /arcade-v2.
import { Suspense, lazy, useEffect, useState, type ReactNode } from "react";
import GameRenderer from "./GameRenderer.tsx";
import LoadingSpinner from "../../components/LoadingSpinner.tsx";
import { fetchWithAuth } from "../../fetchWithAuth.ts";
import { BAND_SONG_EVENT } from "../../station/things/BandSongs.tsx";
import { supabase } from "../../supabaseClient.ts";
import { SECRET_CARTS, unlockedCarts } from "./unlocks.ts";
import { favouriteCarts } from "./favourites.ts";
import { onNewShelf } from "./news.ts";

// Most attract videos play from Supabase Storage (npm run upload:recordings) so
// they aren't copied into every deployment; their stills stay in public/.
// This module deliberately exports arcade data and embeds its renderers.
// eslint-disable-next-line react-refresh/only-export-components
const RECORDINGS = `${import.meta.env.VITE_SUPABASE_URL.replace(/\/+$/, "")}/storage/v1/object/public/game-recordings`;

// eslint-disable-next-line react-refresh/only-export-components
const EightBitEvil = lazy(() => import("./8BitEvil/GameRenderer.jsx"));

interface CustomWindow extends Window {
  customFunctions?: {
    onDeath?: (score: number) => void;
  };
}

type GameInstance = {
  destroy?: (removeCanvas?: boolean) => void;
};

export type MachineData = {
  name: string;
  videoUrl?: string;
  availableOnMobile?: boolean;
  // Games that don't submit scores hide the Leaderboard button.
  // A game with its own LEADERBOARD and QUIT buttons (posting OPEN_LEADERBOARD and QUIT_GAME)
  // can drop the bar over it altogether, and have the height back
  hideToolbar?: boolean;
  hasLeaderboard?: boolean;
  // Playable but unfinished: EARLY ACCESS over its preview, and shelved in a group of their own.
  earlyAccess?: boolean;
  // Earlier still: an early-access game marked ALPHA instead (rough, and changing a lot).
  alpha?: boolean;
  // An early-access game that still spends its first day in NEW GAMES, like a finished one
  newShelf?: boolean;
  // Its place in the FEATURED group, which leads the shelf and the index of every game (1 comes
  // first). Hand-picked: to change what's featured, change these numbers. It doesn't open a
  // secret cart: one that's locked stays locked, one still to be bought stays off the shelf
  featured?: number;
  // One of this device's favourites when the list was built (Arcade/favourites.ts): shelved
  // in a group of their own, after the featured games
  favourite?: boolean;
  // When it arrived (an ISO time, like "2026-10-04T16:00:00-06:00"): a "!" badge until it's
  // played, and a finished game's first day is spent in NEW GAMES (Arcade/news.ts)
  added?: string;
  // When it last changed. A hosted game's is read off its build by itself; this is for
  // games served by this site
  updated?: string;
  // Cartridges that aren't a game of their own: "mystery" only shows its
  // screen and can't be played; "shuffle" plays a random other game.
  // "locked": a secret cart whose code hasn't been typed into WaysideOS yet: its cover art on the
  // shelf, LOCKED once plugged in, and it won't play (set by createArcadeGames, not written here).
  // "wayside": WaysideOS, a code prompt on the cabinet's screen (ArcadeV2/waysideOS.ts).
  // secret: off the shelf until its code is typed into WaysideOS (Arcade/unlocks.ts), or,
  // for "???", until it's bought at the station's ticket counter.
  secret?: boolean;
  special?: "mystery" | "shuffle" | "locked" | "wayside";
  // Label colour and one-line pitch for the /arcade-v2 cartridge shelf.
  // font: a Google Font that suits the game, for its name on the label, marquee and card.
  // about: shown by the info button on the arcade's game card; developer is a GitHub handle.
  cartridge: {
    color: string;
    tagline: string;
    font: { family: string; weight?: number };
    about: { released: string; players: string; genre: string; developer: string };
    // Written in on the back sticker, by hand: a cheat code, a hidden message
    backNote?: string;
    // No sticker on the back at all: just a strip of masking tape with this in marker
    backTape?: string;
    // A blank cassette cart: clear plastic, a plain cassette sticker on the front with this
    // written in by hand, and "Cassette Cart" on the back sticker instead of the name
    cassette?: string;
  };
  game: ReactNode;
};

const ORIGINAL_EIGHT_BIT_EVIL = "8 Bit Evil";
export const mobileArcadeQuery = "(max-width: 768px), (pointer: coarse)";
export const GAME_TOOLBAR_HEIGHT = 32;
const EIGHT_BIT_EVIL_RETURNS_URL =
  "https://scarbone98.github.io/8BitEvilReturnsBuild/";
const HEMLOCKS_TOWER_URL =
  "https://sclondon.github.io/HemlocksTower/build/HemlocksTower.html?v=10d59b2";
const TLALOCS_CURSE_URL = "https://scarbone98.github.io/tlalocs-curse-pinball/?v=4299a9a";
const OOIDASH_URL =
  "https://scarbone98.github.io/Ooidash-web-remake/build/Ooidash.html?v=d653abc";
const SALMON_RUN_2_URL = "https://sclondon.github.io/SalmonRun2/build/index.html?v=a34aa80";
const WIRTWARE_URL = "https://sclondon.github.io/WirtWare/build/index.html?v=e0d184c";
// Godot auto-battler (Super Autoween), a build-only GitHub Pages repo; ?v= is the build's
// commit, to bust the cache. One page, two packs: phones get half-size art
// (index.mobile.pck), desktops the full set.
const SUPER_AUTOWEEN_URL = "https://perhapsjohn.github.io/SuperAutoween/?v=90b0b37";
const HORDE_RUSH_URL = "/horde-rush";
const WAYSIDE_FURY_URL = "/wayside-fury";
const CASINO_URL = "/casino";
const FROG_BALL_URL = "/frog-ball";
const MYSTERY_CRYPT_URL = "/mystery-crypt";
const GHOST_RIDGE_URL = "/ghost-ridge";
const HIPPO_RAPIDS_URL = "/hippo-rapids";
const MUERTOS_URL = "/muertos";
const SCARY_CAPITALIST_URL = "/scary-capitalist";
const SCAREDLE_URL = "/scaredle";
const CROSS_BONES_URL = "/cross-bones";
const DEEP_TIME_URL = "https://scarbone98.github.io/deep-time/?v=8f2bcc0";
const HALLOW_DEEP_URL = "https://scarbone98.github.io/hallow-deep/?v=51a535b";
const PICTO_BOX_URL = "/picto-box";
const BOB_URL = "https://sclondon.github.io/BOB/build/index.html?v=5e3e65b";
// github.com/Sclondon/Atlas
const ATLAS_URL = "https://sclondon.github.io/Atlas/build/index.html?v=cc911dc";
// Lounge (was Scenic Route): github.com/Sclondon/ScenicRoute
const SCENIC_ROUTE_URL = "https://sclondon.github.io/ScenicRoute/build/index.html?v=1ced36d";
const SNOW_GLOBE_URL = "https://sclondon.github.io/snowglobe-sim/?v=e6cf5b1";
const WAYSIDE_GALLERY_URL = "https://sclondon.github.io/WaysideGallery/build/index.html?v=c9eff71";
const BREEDABLE_MONSTERS_URL = "https://sclondon.github.io/BreedableMonsters/build/index.html?v=47b15c4";
const SIMULATRIX_URL = "https://sclondon.github.io/Simulatrix/build/index.html?v=ee30791";
const JACK_O_LANTERN_URL = "https://sclondon.github.io/JackOLantern/build/index.html?v=49c4f72";
// The Godot remake (github.com/scarbone98/8BitEvilReturns-godot), in testing.
export const EIGHT_BIT_EVIL_RETURNS_V2_URL = "https://scarbone98.github.io/8BitEvilReturns-godot/?v=720f9ea";
// Godot daily puzzle (31 Nights), a build-only GitHub Pages repo; ?v= is its commit, to bust the cache.
const THIRTY_ONE_NIGHTS_URL = "https://perhapsjohn.github.io/31Nights/?v=a24eeba";
// Godot party game (Trick or Treat Rush): one page that loads phone.pck on phones (touch
// controls, portrait and landscape layouts) and index.pck on desktop. Build-only GitHub
// Pages repo; ?v= is its build commit, to bust the cache.
const TRICK_OR_TREAT_RUSH_URL = "https://perhapsjohn.github.io/TrickOrTreatRush/?v=bce2a03";
// Its arena is an online battle room on the server's /liquid-metal/ws.
const LIQUID_METAL_URL = "https://sclondon.github.io/LiquidMetal/build/index.html?v=8b3e53c";
// A saucer beaming things up over farm country (github.com/Sclondon/CloseEncounters).
const CLOSE_ENCOUNTERS_URL = "https://sclondon.github.io/CloseEncounters/build/index.html?v=c7b485b";
// The 3D 8 Bit Evil (github.com/Sclondon/OctoberValley), in testing. Its co-op rooms are
// the server's /october-valley/ws.
// Fish & Slips (Penguin Slide until 2026-12-01; the repo and link keep that name): penguin
// racing, solo or online. Its race rooms are the server's /penguins/ws.
const PENGUIN_SLIDE_URL = "https://sclondon.github.io/PenguinSlide/build/index.html?v=4040895";
const OCTOBER_VALLEY_URL = "https://sclondon.github.io/OctoberValley/build/index.html?v=dc264d1";
// Roguelike Space Invaders on a diorama table (github.com/Sclondon/DenverVsTheUniverse), in testing.
const DENVER_VS_URL = "https://sclondon.github.io/DenverVsTheUniverse/build/index.html?v=075aa17";
// A touch-first 3D character controller after Inside (github.com/Sclondon/Outside), in testing.
const OUTSIDE_URL = "https://sclondon.github.io/Outside/build/index.html?v=8348b89";
// A glider, a sky of clouds and a fleet of airships (github.com/Sclondon/DaughterOfTheWind), in testing.
const DAUGHTER_OF_THE_WIND_URL = "https://sclondon.github.io/DaughterOfTheWind/build/index.html?v=98d569b";
// A frog band on a riverboat, and a camera desk for filming it (github.com/Sclondon/Frogulizer).
const FROGULIZER_URL = "https://sclondon.github.io/Frogulizer/build/index.html?v=4cc8675";
// A bandsman with the whole band on his back: five note buttons, seven instruments and a loop
// station (github.com/Sclondon/OneManBand).
const ONE_MAN_BAND_URL = "https://sclondon.github.io/OneManBand/build/index.html?v=b7075e5";
// Cauldron (was Hubble Bubble): Granny Grumblewart's potion shop. Brew what the customers order, stir it
// till it poofs, and get marked on it (github.com/Sclondon/HubbleBubble; the repo keeps the old name).
const CAULDRON_URL = "https://sclondon.github.io/HubbleBubble/build/index.html?v=234a756";
// A raccoon 3D platformer on a Pacific Northwest hill, after Banjo-Kazooie (github.com/Sclondon/Ringtail), in testing.
const RINGTAIL_URL = "https://sclondon.github.io/Ringtail/build/index.html?v=8426624";
// Mouse in the House (Felt Mouse until 2026-12-01; the repo and link keep that name): a felt mouse who lives in a mug
// of cocoa explores a kitchen decorated for Christmas, finds star cookies and keeps away from the cat (stick, jump,
// interact). No score (github.com/Sclondon/FeltMouse).
const MOUSE_IN_THE_HOUSE_URL = "https://sclondon.github.io/FeltMouse/build/index.html?v=dd14eeb";
// Fish Viewer: pick any of Gulp's sea life (158 kinds) and watch it swim about open water. No score
// (github.com/Sclondon/FishViewer).
const FISH_VIEWER_URL = "https://sclondon.github.io/FishViewer/build/index.html?v=70dd02a";
// Waddle Waltz (repo IcePond): a penguin ice skating on a frozen pond on a little snowy planet (strides, carves, jumps, spins).
// No score (github.com/Sclondon/IcePond).
const WADDLE_WALTZ_URL = "https://sclondon.github.io/IcePond/build/index.html?v=c9d77e9";
// Sirocco (placeholder name): fly a ship between planets, trade, upgrade, deal with pirates. No scores
// (github.com/Sclondon/Sirocco).
const SIROCCO_URL = "https://sclondon.github.io/Sirocco/build/index.html?v=af4e564";
// Wormrider (placeholder name): you are a giant sand worm in a desert arena 4 km across: steer, boost, dive,
// breach, eat and grow; online with up to 10 players (/wormrider/ws), AI worms fill the room. No scores
// (github.com/Sclondon/Wormrider).
const WORMRIDER_URL = "https://sclondon.github.io/Wormrider/build/index.html?v=18acb6d";
// Pond (placeholder name): a small pond in a 3D diorama; add and take away species, change the sun, rain, warmth and
// runoff, and the food web reacts. No scores (github.com/Sclondon/Pond).
const POND_URL = "https://sclondon.github.io/Pond/build/index.html?v=d60c0da";
// Ninja Star (placeholder name): flick to throw stars at paper ninjas through four scenes and a wind-up toad boss.
// No scores sent to the site (github.com/Sclondon/NinjaStar).
const NINJA_STAR_URL = "https://sclondon.github.io/NinjaStar/build/index.html?v=450301e";
// Cryptlins isn't a cartridge: it's the cellar under the station's trap door (src/station/PetFrame.tsx),
// which talks to it; the build rests until that page shows it, so it can't be a plain cart.
// Nor is Pocket Aquarium: it's the tank on top of the station's lockers, in the same frame.
// (a build served from this machine can stand in for either while working on it: VITE_CRYPTLINS_URL, VITE_POCKET_AQUARIUM_URL)
export const CRYPTLINS_URL = (import.meta.env.VITE_CRYPTLINS_URL as string | undefined) || "https://sclondon.github.io/Cryptlins/build/index.html?v=929a298";
export const POCKET_AQUARIUM_URL = (import.meta.env.VITE_POCKET_AQUARIUM_URL as string | undefined) || "https://sclondon.github.io/PocketAquarium/build/index.html?v=722ef2a";
// Godot .io game: one page that loads a lighter package on phones (index.mobile.pck) and the
// full one on desktop; online rooms go through relay.waysidejunction.com. Posts PLAYER_DIED
// with the night's candy total at midnight; asks for the session (unityReady) to name the
// player's gang after their username. Served from a build-only GitHub Pages repo;
// ?v= is that repo's build commit, to bust the cache.
const TRICK_OR_TREAT_IO_URL = "https://perhapsjohn.github.io/TrickOrTreatIo/?v=d2fc088";
// Godot voxel stealth game (Lawn Order): a small dog sneaks into the neighbours' yards to
// poop on their lawns. Campaign, Arcade modes and online rooms through the Wayside relay. Asks
// for the session (unityReady) to use the signed-in username as its player name and Junction
// login; a finished Paper Route posts its total as PLAYER_DIED. One page, two packs: phones get
// index.mobile.pck (touch controls, a turn-sideways card), desktops index.pck. Build-only
// GitHub Pages repo; ?v= is its commit.
const LAWN_ORDER_URL = "https://perhapsjohn.github.io/LawnOrder/?v=5a6b0d9";
// Godot photo safari (Cryptid Snap): ride a station wagon down a county road on Halloween night
// 1986 and photograph cryptids; online CB Rally (2-4) through the Wayside relay. One page, two
// packs: phones get index.mobile.pck, desktops index.pck. Asks for the session (unityReady) to
// use the username as the CB handle; posts PLAYER_DIED with each single-player report's total.
// Build-only GitHub Pages repo; ?v= is its commit, to bust the cache.
const CRYPTID_SNAP_URL = "https://perhapsjohn.github.io/CryptidSnap/?v=7159456";
// Godot tower defence (Boo Pop TD): a portrait
// layout on phones (the field turned a quarter, shop and upgrades as bottom sheets, its own
// on-screen keyboard), landscape on desktop. One page, two packs: phones get
// index.mobile.pck, desktops index.pck. Asks for the session (unityReady) to use the
// username as the player name; posts PLAYER_DIED when a single-player game ends (win or
// lose) with the last round cleared. Co-op / versus go through the Wayside relay and are
// never scored here. Build-only GitHub Pages repo; ?v= is the repo's build commit.
const BOO_POP_TD_URL = "https://perhapsjohn.github.io/BooPopTD/?v=8fc54f3";
// Godot 3D kart racer (Kart-o'-Lantern): one page, two packs (phones get index.mobile.pck,
// desktops index.pck), touch controls and its own on-screen keyboard; online rooms go
// through relay.waysidejunction.com. Asks for the session (unityReady) to make the
// player's username their racer name; posts PLAYER_DIED with player 1's points at the
// end of a Grand Prix. Build-only GitHub Pages repo; ?v= is its commit.
const KART_O_LANTERN_URL = "https://perhapsjohn.github.io/KartOLantern/?v=3455913";
// Godot 3D platform fighter (Graveyard Smash 3D): one page, two packs (phones get
// index.mobile.pck, desktops index.pck), touch controls, its own on-screen keyboard and
// a turn-sideways card on an upright phone; online rooms go through
// relay.waysidejunction.com. Asks for the session (unityReady) to make the username its
// online name; posts PLAYER_DIED with a Classic run's score when the run ends (cleared or
// given up). Build-only GitHub Pages repo; ?v= is its commit.
const GRAVEYARD_SMASH_3D_URL = "https://perhapsjohn.github.io/GraveyardSmash3D/?v=099fa12";
// Godot co-op potion kitchen (Overbrewed): one page, two packs (phones get index.mobile.pck,
// desktops index.pck), touch controls, its own on-screen keyboard and a turn-sideways card on
// an upright phone; online rooms go through relay.waysidejunction.com. Asks for the session
// (unityReady) and uses the username as the online name (it logs in with it, as a typed name
// would); posts PLAYER_DIED with the crew's coins when an Endless Night run ends.
// Build-only GitHub Pages repo; ?v= is its commit.
const OVERBREWED_URL = "https://perhapsjohn.github.io/Overbrewed/?v=5aec030";
// Godot Halloween dungeon crawler (Ghauntlet): one page, two packs (phones get
// index.mobile.pck, desktops index.pck), touch controls and a turn-sideways card on an
// upright phone; online rooms go through relay.waysidejunction.com. Asks for the session
// (unityReady) and uses the username as the online name (it logs in with it, as a typed
// name would, unless the player already signed in by name); posts PLAYER_DIED with the
// last floor's score when an Endless Crypt run ends. Build-only GitHub Pages repo; ?v= is
// its commit.
const GHAUNTLET_URL = "https://perhapsjohn.github.io/Ghauntlet/?v=ef9b2d8";

type ArcadeMessage = {
  type?: unknown;
  score?: unknown;
};

// Relative URLs are games served by this site, like /horde-rush
function getUrlOrigin(url: string) {
  return new URL(url, window.location.href).origin;
}

function isArcadeMessage(value: unknown): value is ArcadeMessage {
  return typeof value === "object" && value !== null;
}

// Guests can play but not save; the page listens for this to offer a sign-in
export const GUEST_SCORE_EVENT = "arcade:guest-score";
export type GuestScore = { game: string; score: number };

export async function submitArcadeScore(game: string, score: unknown, details?: { arenaRun: import("../../../server/shared/waysideFury/u1Arena.js").ArenaRunReceipt }) {
  const metricValue = Number(score);
  if (!Number.isFinite(metricValue) || metricValue < 0) return;

  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session) {
    window.dispatchEvent(
      new CustomEvent<GuestScore>(GUEST_SCORE_EVENT, { detail: { game, score: metricValue } })
    );
    return;
  }

  const response = await fetchWithAuth("/games/submitScore", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      game,
      metricName: "score",
      metricValue,
      ...(details ?? {}),
    }),
  });

  if (!response.ok) {
    console.error(`Score submission failed for ${game}`, await response.text());
    return;
  }

  // What the run paid, and any challenge it just won, for the cabinet's ticket dispenser
  const { data } = (await response.json().catch(() => ({}))) as { data?: ScoreReward };
  const challenges = (data?.weeklyChallengeRewards ?? []).reduce((sum, reward) => sum + (reward.claimed ? Number(reward.rewardCoins) || 0 : 0), 0);
  const tickets = (Number(data?.coinsAwarded) || 0) + challenges;
  if (tickets > 0) {
    window.dispatchEvent(new CustomEvent<TicketsWon>(TICKETS_EVENT, { detail: { game, tickets, balance: data?.coinBalance ?? null } }));
  }
}

type ScoreReward = {
  coinsAwarded?: number;
  coinBalance?: number | null;
  weeklyChallengeRewards?: { claimed?: boolean; rewardCoins?: number }[];
};

// Tickets a signed-in run won: the arcade's dispenser feeds them out, the wallet catches up
export const TICKETS_EVENT = "arcade:tickets";
export type TicketsWon = { game: string; tickets: number; balance: number | null };

function isTrustedGameMessage(
  iframe: HTMLIFrameElement,
  event: MessageEvent,
  expectedOrigin: string
) {
  return event.source === iframe.contentWindow && event.origin === expectedOrigin;
}

// Answers a game's "unityReady" with the signed-in player's session, as the
// Unity 8 Bit Evil Returns expects. Returns the cleanup for GameRenderer.
export function sendSessionWhenReady(iframe: HTMLIFrameElement, gameUrl: string) {
  const expectedOrigin = getUrlOrigin(gameUrl);
  const handleMessage = async (e: MessageEvent) => {
    if (!isTrustedGameMessage(iframe, e, expectedOrigin)) return;
    if (!isArcadeMessage(e.data) || e.data.type !== "unityReady") return;
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.user?.id) return;
    (e.source as WindowProxy | null)?.postMessage(
      {
        type: "SCARATHON_USER",
        userId: session.user.id,
        accessToken: session.access_token,
        apiBaseUrl: import.meta.env.VITE_BASE_URL || "",
      },
      e.origin
    );
  };
  window.addEventListener("message", handleMessage);
  return () => window.removeEventListener("message", handleMessage);
}

// Answers Fish & Slips' "PLAYER_NAME_PLEASE" with the signed-in player's username (null for
// a guest), and again if someone signs in or out. Only ever the username: never the session,
// and never an email if there's no username. It's for show, not proof of who anyone is.
export function sendNameWhenAsked(iframe: HTMLIFrameElement, gameUrl: string) {
  const expectedOrigin = getUrlOrigin(gameUrl);
  let asked = false;
  let sentFor: string | null | undefined; // whose name it has (null for a guest)
  let fetching: string | null = null; // whose name is on its way
  let turn = 0;

  const send = async (userId: string | null) => {
    // asking again mustn't throw away a slow answer
    if (userId && fetching === userId) return;
    const mine = ++turn;
    fetching = userId;
    let name: string | null = null;
    if (userId) {
      const response = await fetchWithAuth("/user").catch(() => null);
      if (mine === turn) fetching = null;
      if (!response?.ok) return; // it asks again
      const username = (await response.json().catch(() => null))?.data?.username;
      name = typeof username === "string" && username ? username : null;
    }
    if (mine !== turn) return; // someone has signed in or out since
    sentFor = userId;
    iframe.contentWindow?.postMessage({ type: "PLAYER_NAME", name }, expectedOrigin);
  };

  const handleMessage = async (e: MessageEvent) => {
    if (!isTrustedGameMessage(iframe, e, expectedOrigin)) return;
    if (!isArcadeMessage(e.data) || e.data.type !== "PLAYER_NAME_PLEASE") return;
    asked = true;
    const {
      data: { session },
    } = await supabase.auth.getSession();
    void send(session?.user?.id ?? null);
  };
  window.addEventListener("message", handleMessage);

  const {
    data: { subscription },
  } = supabase.auth.onAuthStateChange((_event, session) => {
    const userId = session?.user?.id ?? null;
    if (!asked || userId === (fetching ?? sentFor)) return;
    // the old name goes at once, even if the new one can't be fetched
    void send(null);
    // outside the callback, where Supabase can't be called
    if (userId) setTimeout(() => void send(userId), 0);
  });
  return () => {
    window.removeEventListener("message", handleMessage);
    subscription.unsubscribe();
    turn++;
  };
}

// 8 Bit Evil Returns V2's co-op lobby asks the page to share a room's invite
// link (/8ber?room=CODE): the phone's share sheet, else the clipboard. The page
// does it because the game's frame isn't allowed to. Answers SHARE_DONE with
// "shared", "copied" or "failed".
export function shareRoomLinks(iframe: HTMLIFrameElement, gameUrl: string) {
  const expectedOrigin = getUrlOrigin(gameUrl);
  const handleMessage = async (e: MessageEvent) => {
    if (!isTrustedGameMessage(iframe, e, expectedOrigin)) return;
    if (!isArcadeMessage(e.data) || e.data.type !== "SHARE_LINK") return;
    const code = String((e.data as { code?: unknown }).code ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4);
    if (code.length !== 4) return;
    const url = `${window.location.origin}/8ber?room=${code}`;
    let how = "failed";
    try {
      if (navigator.share) {
        await navigator.share({ title: "8 Bit Evil Returns", text: "Join my co-op room!", url });
        how = "shared";
      } else {
        await navigator.clipboard.writeText(url);
        how = "copied";
      }
    } catch {
      try {
        await navigator.clipboard.writeText(url);
        how = "copied";
      } catch {
        how = "failed";
      }
    }
    (e.source as WindowProxy | null)?.postMessage({ type: "SHARE_DONE", how }, e.origin);
  };
  window.addEventListener("message", handleMessage);
  return () => window.removeEventListener("message", handleMessage);
}

function listenForPlayerDiedScores(
  iframe: HTMLIFrameElement,
  game: string,
  gameUrl: string
) {
  const expectedOrigin = getUrlOrigin(gameUrl);

  const handleMessage = async (event: MessageEvent) => {
    if (!isTrustedGameMessage(iframe, event, expectedOrigin)) return;
    if (!isArcadeMessage(event.data) || event.data.type !== "PLAYER_DIED") return;

    await submitArcadeScore(game, event.data.score);
  };

  window.addEventListener("message", handleMessage);
  return () => window.removeEventListener("message", handleMessage);
}

// One Man Band asks for the loop it's playing to go on the station's radio: it's kept on the
// player's account (server/routes/bandSongs.js) and the game is told the name it was given,
// or that it couldn't be (a guest has no radio of their own to put it on)
function listenForBandSongs(iframe: HTMLIFrameElement, gameUrl: string) {
  const expectedOrigin = getUrlOrigin(gameUrl);

  const handleMessage = async (event: MessageEvent) => {
    if (!isTrustedGameMessage(iframe, event, expectedOrigin)) return;
    if (!isArcadeMessage(event.data) || event.data.type !== "ONE_MAN_BAND_SONG") return;
    const answer = (body: object) =>
      (event.source as WindowProxy | null)?.postMessage({ type: "ONE_MAN_BAND_SAVED", ...body }, event.origin);
    try {
      const response = await fetchWithAuth("/band-songs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ song: (event.data as { song?: unknown }).song }),
      });
      const body = await response.json().catch(() => ({}));
      if (response.status === 401) return answer({ ok: false, why: "signin" });
      if (!response.ok) return answer({ ok: false, why: "error" });
      window.dispatchEvent(new Event(BAND_SONG_EVENT));
      answer({ ok: true, name: (body as { data?: { name?: string } }).data?.name ?? "" });
    } catch {
      answer({ ok: false, why: "error" });
    }
  };

  window.addEventListener("message", handleMessage);
  return () => window.removeEventListener("message", handleMessage);
}

export function normalizeMachineName(name: string) {
  return name
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, "");
}

export function useIsMobileArcade() {
  const getMatches = () =>
    typeof window !== "undefined" &&
    window.matchMedia(mobileArcadeQuery).matches;

  const [isMobile, setIsMobile] = useState(getMatches);

  useEffect(() => {
    const mediaQuery = window.matchMedia(mobileArcadeQuery);
    const handleChange = () => setIsMobile(mediaQuery.matches);

    handleChange();
    mediaQuery.addEventListener("change", handleChange);

    return () => {
      mediaQuery.removeEventListener("change", handleChange);
    };
  }, []);

  return isMobile;
}

// Builds the list fresh; call it once per page (e.g. in useMemo).
export function createArcadeGames(): MachineData[] {
  const unlocked = unlockedCarts();
  const games: MachineData[] = [
    // Not games so much as things to do: they sit left of Shuffle (where the shelf starts)
    {
      name: "WaysideOS",
      cartridge: {
        color: "#3f6e8c",
        tagline: "Boots to a prompt. Know any codes?",
        font: { family: "VT323" },
        about: { released: "2026", players: "Single player", genre: "Operating system", developer: "sclondon" },
        backNote: "try HELP",
        cassette: "Admin Terminal",
      },
      // No video: the cabinet draws its screen live. The URL finds its label, stills/WaysideOS.jpg
      videoUrl: `${RECORDINGS}/WaysideOS.mp4`,
      hasLeaderboard: false,
      special: "wayside",
      game: null,
    },
    {
      // The arcade's message board: a General board and the Scareathon's, posts, replies, reactions
      name: "Wayside Online",
      cartridge: {
        color: "#1a2a6c",
        tagline: "Dial in. Post, reply, react.",
        font: { family: "Press Start 2P" },
        about: { released: "2026", players: "Everyone", genre: "Message board", developer: "scarbone98" },
        backNote: "Be kind on the line.",
        cassette: "Wayside Online",
      },
      // No video: the URL finds its label still, stills/WaysideOnline.jpg, which the cabinet shows
      videoUrl: `${RECORDINGS}/WaysideOnline.mp4`,
      hasLeaderboard: false,
      game: (
        <GameRenderer
          title="Wayside Online"
          url="/wayside-online"
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
        />
      ),
    },
    {
      name: "Wayside Gallery",
      cartridge: {
        color: "#b8894f",
        tagline: "Walk through a gallery of Stewart's art.",
        font: { family: "Cormorant Garamond", weight: 600 },
        about: { released: "2026", players: "Single player", genre: "Virtual gallery", developer: "sclondon" },
        cassette: "Gallery",
      },
      videoUrl: `${RECORDINGS}/WaysideGallery.mp4`,
      hasLeaderboard: false,
      game: (
        <GameRenderer
          title="Wayside Gallery"
          url={WAYSIDE_GALLERY_URL}
          desktopAspectRatio={16 / 9}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
        />
      ),
    },
    {
      name: "Picto Box",
      cartridge: {
        color: "#e8853a",
        tagline: "Snap a picto. Hang it on the wall for a day.",
        font: { family: "Chewy" },
        about: { released: "2026", players: "Everyone", genre: "Community camera", developer: "sclondon" },
        backNote: "Say cheese!",
        cassette: "Picto Box",
      },
      videoUrl: `${RECORDINGS}/PictoBoxLogo.mp4`,
      hasLeaderboard: false,
      game: (
        <GameRenderer
          title="Picto Box"
          url={PICTO_BOX_URL}
          desktopAspectRatio={4 / 5}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
          allow="camera"
        />
      ),
    },
    {
      // Where the shelf starts (the non-game carts sit to its left)
      name: "Shuffle",
      cartridge: {
        color: "#f2c14e",
        tagline: "Plays a random game.",
        font: { family: "Bungee" },
        about: { released: "2026", players: "Single player", genre: "Any of them", developer: "sclondon" },
      },
      videoUrl: `${RECORDINGS}/Shuffle.mp4`,
      hasLeaderboard: false,
      special: "shuffle",
      game: null,
    },
    {
      name: "8 Bit Evil Returns",
      cartridge: {
        color: "#e0433b",
        tagline: "The pixel nightmare is back.",
        font: { family: "Press Start 2P" },
        about: { released: "2024", players: "Multiplayer", genre: "Retro action", developer: "sclondon + scarbone98" },
        backNote: "Beat it with the lights off. Twice.",
      },
      videoUrl: `${RECORDINGS}/8BitEvilReturnsMenu.mp4`,
      game: (
        <GameRenderer
          title="8 Bit Evil Returns"
          url={EIGHT_BIT_EVIL_RETURNS_URL}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
          onLoad={(iframe) => {
            const expectedOrigin = getUrlOrigin(EIGHT_BIT_EVIL_RETURNS_URL);

            const handleMessage = async (e: MessageEvent) => {
              if (!isTrustedGameMessage(iframe, e, expectedOrigin)) return;
              if (!isArcadeMessage(e.data)) return;

              if (e.data.type === "unityReady") {
                const {
                  data: { session },
                } = await supabase.auth.getSession();

                if (session?.user?.id) {
                  (e.source as WindowProxy | null)?.postMessage(
                    {
                      type: "SCARATHON_USER",
                      userId: session.user.id,
                      accessToken: session.access_token,
                      apiBaseUrl: import.meta.env.VITE_BASE_URL || "",
                    },
                    e.origin
                  );
                }
              }

              if (e.data.type === "PLAYER_DIED") {
                await submitArcadeScore("8 Bit Evil Returns", e.data.score);
              }
            };
            window.addEventListener("message", handleMessage);

            return () => {
              window.removeEventListener("message", handleMessage);
            };
          }}
        />
      ),
    },
    {
      name: "Hemlock's Tower",
      cartridge: {
        color: "#3fb68b",
        tagline: "Climb out from the deep.",
        font: { family: "Cinzel Decorative", weight: 700 },
        about: { released: "2024", players: "Single player", genre: "Vertical platformer", developer: "sclondon" },
        backNote: "Don't look down past floor 40. Something looks back.",
      },
      videoUrl: `${RECORDINGS}/HemlocksTower.mp4`,
      game: (
        <GameRenderer
          title="Hemlock's Tower"
          url={HEMLOCKS_TOWER_URL}
          desktopAspectRatio={16 / 9}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
          onLoad={(iframe) =>
            listenForPlayerDiedScores(iframe, "Hemlock's Tower", HEMLOCKS_TOWER_URL)
          }
        />
      ),
    },
    {
      name: "Tlaloc’s Curse",
      cartridge: {
        color: "#2f86d6",
        tagline: "Pinball under a storm god’s curse.",
        font: { family: "Tilt Warp" },
        about: { released: "2025", players: "Single player", genre: "Pinball", developer: "scarbone98" },
        backNote: "Tilt it during a storm. Trust me.",
      },
      videoUrl: `${RECORDINGS}/TlalocsCursePinball.mp4`,
      game: (
        <GameRenderer
          title="Tlaloc’s Curse"
          url={TLALOCS_CURSE_URL}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
          onLoad={(iframe) =>
            listenForPlayerDiedScores(iframe, "Tlaloc’s Curse", TLALOCS_CURSE_URL)
          }
        />
      ),
    },
    {
      name: "Ooidash",
      cartridge: {
        color: "#f2a93b",
        tagline: "Dash for the high score.",
        font: { family: "Russo One" },
        about: { released: "2024", players: "Single player", genre: "Endless runner", developer: "scarbone98" },
      },
      videoUrl: `${RECORDINGS}/Ooidash.mp4`,
      game: (
        <GameRenderer
          title="Ooidash"
          url={OOIDASH_URL}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
          onLoad={(iframe) =>
            listenForPlayerDiedScores(iframe, "Ooidash", OOIDASH_URL)
          }
        />
      ),
    },
    {
      name: "Salmon Run 2",
      cartridge: {
        color: "#f07a5a",
        tagline: "A sockeye's run home, from the deep ocean to the mountain lake. Land your tricks on the beat.",
        font: { family: "Luckiest Guy" },
        about: { released: "2026", players: "Single player", genre: "Rhythm trick racer", developer: "sclondon" },
        backNote: "Reefside or Aurora. That's the way to Japan.",
      },
      videoUrl: `${RECORDINGS}/SalmonRun2_v3.mp4`,
      game: (
        <GameRenderer
          title="Salmon Run 2"
          url={SALMON_RUN_2_URL}
          desktopAspectRatio={16 / 9}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
          onLoad={(iframe) =>
            listenForPlayerDiedScores(iframe, "Salmon Run 2", SALMON_RUN_2_URL)
          }
        />
      ),
    },
    {
      name: "WirtWare",
      cartridge: {
        color: "#a86ee0",
        tagline: "Tiny games, faster and faster.",
        font: { family: "Titan One" },
        about: { released: "2026", players: "Single player", genre: "Microgames", developer: "sclondon" },
        backNote: "If it asks you a question, lie.",
      },
      videoUrl: "/game-recordings/WirtWare.mp4",
      game: (
        <GameRenderer
          title="WirtWare"
          url={WIRTWARE_URL}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
          onLoad={(iframe) =>
            listenForPlayerDiedScores(iframe, "WirtWare", WIRTWARE_URL)
          }
        />
      ),
    },
    // Godot auto-battler: build a crew of spooky critters in the shop, they fight on their
    // own. A finished Arena/Practice run reports its skulls (0-10 battles won) as PLAYER_DIED.
    // Online play (versus rooms, ghosts) runs through relay.waysidejunction.com.
    {
      name: "Super Autoween",
      added: "2026-10-04T15:29:21-06:00",
      cartridge: {
        color: "#4a1f5c",
        tagline: "Build a crew of creepy critters. Survive till dawn.",
        font: { family: "Chewy" },
        about: { released: "2026", players: "1-2 players", genre: "Auto-battler", developer: "perhapsJohn" },
        backNote: "Three of a kind levels up. Freeze the good ones.",
      },
      videoUrl: `${RECORDINGS}/SuperAutoween.mp4`,
      game: (
        <GameRenderer
          title="Super Autoween"
          url={SUPER_AUTOWEEN_URL}
          desktopAspectRatio={16 / 9}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
          onLoad={(iframe) =>
            listenForPlayerDiedScores(iframe, "Super Autoween", SUPER_AUTOWEEN_URL)
          }
        />
      ),
    },
    {
      name: "Crypt Clash",
      earlyAccess: true,
      cartridge: {
        color: "#7d8a99",
        tagline: "Last one standing wins.",
        font: { family: "Grenze Gotisch", weight: 700 },
        about: { released: "2026", players: "Multiplayer", genre: "Lane card battler", developer: "scarbone98" },
      },
      videoUrl: `${RECORDINGS}/CryptClash.mp4`,
      hasLeaderboard: false,
      game: (
        <GameRenderer
          title="Crypt Clash"
          url="/crypt-clash"
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
        />
      ),
    },
    {
      // The betting hall: Monster Bash (watch the brawls, bet on who wins) and the
      // house games off its lobby (racing, slots, roulette, picture poker)
      name: "Monster House",
      added: "2026-10-07T00:10:00-06:00",
      cartridge: {
        color: "#8f2d1f",
        tagline: "Fights, races, reels and cards. Bet your tickets.",
        font: { family: "Bangers" },
        about: { released: "2026", players: "Everyone watching", genre: "Betting hall", developer: "scarbone98" },
      },
      videoUrl: `${RECORDINGS}/Casino.mp4`,
      hasLeaderboard: false,
      game: (
        <GameRenderer
          title="Monster House"
          url={CASINO_URL}
          desktopAspectRatio={16 / 9}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
        />
      ),
    },
    {
      name: "Horde Rush",
      cartridge: {
        color: "#c23b5a",
        tagline: "Grow your squad, blast the horde.",
        font: { family: "Black Ops One" },
        about: { released: "2026", players: "Single player", genre: "Crowd-runner shooter", developer: "scarbone98" },
      },
      videoUrl: `${RECORDINGS}/HordeRush.mp4`,
      game: (
        <GameRenderer
          title="Horde Rush"
          url={HORDE_RUSH_URL}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
          onLoad={(iframe) =>
            listenForPlayerDiedScores(iframe, "Horde Rush", HORDE_RUSH_URL)
          }
        />
      ),
    },
    {
      name: "Wayside Fury",
      // Kept local until the owner can move the preview to Supabase Storage.
      videoUrl: "/game-recordings/WaysideFury.mp4",
      availableOnMobile: true,
      added: "Thu 2026-10-08 7:59 AM PDT (UTC-07:00)",
      cartridge: {
        color: "#b34836",
        tagline: "Five years later, the real evil arrives.",
        font: { family: "Bangers" },
        about: { released: "2026", players: "1–4 players", genre: "Action RPG", developer: "szaneer" },
      },
      game: (
        <GameRenderer
          title="Wayside Fury"
          url={WAYSIDE_FURY_URL}
          desktopAspectRatio={16 / 9}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
          onLoad={(iframe) =>
            listenForPlayerDiedScores(iframe, "Wayside Fury", WAYSIDE_FURY_URL)
          }
        />
      ),
    },
    {
      name: "Frog Ball",
      updated: "2026-10-27T14:05:37-06:00",
      cartridge: {
        color: "#6cc04a",
        tagline: "Roll a frog through dream worlds.",
        font: { family: "Fredoka", weight: 600 },
        about: { released: "2026", players: "Multiplayer", genre: "Rolling platformer", developer: "scarbone98" },
      },
      videoUrl: `${RECORDINGS}/FrogBall.mp4`,
      game: (
        <GameRenderer
          title="Frog Ball"
          url={FROG_BALL_URL}
          desktopAspectRatio={16 / 9}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
          onLoad={(iframe) =>
            listenForPlayerDiedScores(iframe, "Frog Ball", FROG_BALL_URL)
          }
        />
      ),
    },
    {
      name: "Mystery Crypt",
      earlyAccess: true,
      cartridge: {
        color: "#5b3a8c",
        tagline: "Crawl the crypt, recruit the monsters.",
        font: { family: "Creepster" },
        about: { released: "2026", players: "Single player", genre: "Dungeon crawler", developer: "scarbone98" },
        backNote: "The 4th door on the left was never there.",
      },
      videoUrl: `${RECORDINGS}/MysteryCrypt.mp4`,
      game: (
        <GameRenderer
          title="Mystery Crypt"
          url={MYSTERY_CRYPT_URL}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
          onLoad={(iframe) =>
            listenForPlayerDiedScores(iframe, "Mystery Crypt", MYSTERY_CRYPT_URL)
          }
        />
      ),
    },
    {
      name: "Ghost Ridge",
      updated: "2026-10-27T14:00:00-06:00",
      cartridge: {
        color: "#2b2150",
        tagline: "Shred the haunted mountain.",
        font: { family: "Nosifer" },
        about: { released: "2026", players: "Single player", genre: "Snowboarding", developer: "scarbone98" },
      },
      videoUrl: `${RECORDINGS}/GhostRidge.mp4`,
      game: (
        <GameRenderer
          title="Ghost Ridge"
          url={GHOST_RIDGE_URL}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
          onLoad={(iframe) =>
            listenForPlayerDiedScores(iframe, "Ghost Ridge", GHOST_RIDGE_URL)
          }
        />
      ),
    },
    // Co-op raft game built into the site: 2 or 4 hippos on one round raft fart their way down a
    // river past boulders, spiked buoys, sweepers and logs. Rooms by code (the server runs the
    // raft, bots take empty seats), or solo with bots. No scores: it's about the finish.
    {
      name: "Hippo Rapids",
      added: "2026-10-17T13:00:00-05:00",
      earlyAccess: true,
      alpha: true,
      cartridge: {
        color: "#2b8fe0",
        tagline: "Four hippos. One raft. Zero brakes.",
        font: { family: "Luckiest Guy" },
        about: { released: "2026", players: "Solo, or 2-4 online with bots", genre: "Co-op raft chaos", developer: "scarbone98" },
        backNote: "Beans are not infinite.",
      },
      // Not uploaded to the bucket yet: npm run upload:recordings.
      videoUrl: `${RECORDINGS}/HippoRapids.mp4`,
      hasLeaderboard: false,
      game: (
        <GameRenderer
          title="Hippo Rapids"
          url={HIPPO_RAPIDS_URL}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
        />
      ),
    },
    {
      name: "Muertos",
      cartridge: {
        color: "#7a0c0a",
        tagline: "Survive the night in Old San Juan.",
        font: { family: "Black Ops One" },
        about: { released: "2026", players: "Single player", genre: "Zombie survival shooter", developer: "scarbone98" },
        backNote: "Property of the night shift. DO NOT RETURN.",
      },
      videoUrl: `${RECORDINGS}/Muertos.mp4`,
      game: (
        <GameRenderer
          title="Muertos"
          url={MUERTOS_URL}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
          onLoad={(iframe) =>
            listenForPlayerDiedScores(iframe, "Muertos", MUERTOS_URL)
          }
        />
      ),
    },
    // Idle tycoon in the AdVenture Capitalist mould, built into the site. Saves in the
    // browser and on the account; a haunt (prestige) that adds 10% to the Phantom Investors
    // earned in all posts that total as PLAYER_DIED.
    {
      name: "Scary Capitalist",
      added: "2026-10-07T12:00:00-06:00",
      videoUrl: "/game-recordings/ScaryCapitalist.mp4",
      cartridge: {
        color: "#3fae4c",
        tagline: "Invest in the night. Haunt the market.",
        font: { family: "Bungee" },
        about: { released: "2026", players: "Single player", genre: "Idle tycoon", developer: "scarbone98" },
        backNote: "Haunt when it doubles your ghosts.",
      },
      game: (
        <GameRenderer
          title="Scary Capitalist"
          url={SCARY_CAPITALIST_URL}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
          onLoad={(iframe) =>
            listenForPlayerDiedScores(iframe, "Scary Capitalist", SCARY_CAPITALIST_URL)
          }
        />
      ),
    },
    // Daily word puzzles built into the site (pages/DailyPuzzles): a new one every midnight US
    // Eastern. Played through the server (routes/dailyPuzzles.js), which writes their
    // leaderboard scores and pays their tickets itself, so they post nothing to the cabinet.
    {
      name: "Scaredle",
      added: "2026-10-07T12:00:00-06:00",
      videoUrl: "/game-recordings/Scaredle.mp4",
      cartridge: {
        color: "#ff8a1f",
        tagline: "One spooky word a day. Six guesses.",
        font: { family: "Creepster" },
        about: { released: "2026", players: "Single player", genre: "Daily word puzzle", developer: "scarbone98" },
        backNote: "Start with GHOST.",
      },
      game: (
        <GameRenderer
          title="Scaredle"
          url={SCAREDLE_URL}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
        />
      ),
    },
    {
      name: "Cross Bones",
      added: "2026-10-07T12:00:00-06:00",
      videoUrl: "/game-recordings/CrossBones.mp4",
      cartridge: {
        color: "#e9dcc0",
        tagline: "A haunted crossword every midnight.",
        font: { family: "Special Elite" },
        about: { released: "2026", players: "Single player", genre: "Daily crossword", developer: "scarbone98" },
        backNote: "Bones fit together. So do words.",
      },
      game: (
        <GameRenderer
          title="Cross Bones"
          url={CROSS_BONES_URL}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
        />
      ),
    },
    // Godot daily puzzle: a new night every October day at 00:00 UTC, four rounds.
    // A finished night's score (0-400, 800 on Halloween) comes back as PLAYER_DIED;
    // the cart also sends the session so the guestbook can offer the player's name.
    {
      name: "31 Nights",
      added: "2026-10-04T15:29:21-06:00",
      cartridge: {
        color: "#e8651c",
        tagline: "One door opens every night until Halloween.",
        font: { family: "Cormorant Garamond", weight: 700 },
        about: { released: "2026", players: "Single player", genre: "Daily puzzle", developer: "perhapsJohn" },
        backNote: "Come back tomorrow night.",
      },
      videoUrl: `${RECORDINGS}/31Nights.mp4`,
      game: (
        <GameRenderer
          title="31 Nights"
          url={THIRTY_ONE_NIGHTS_URL}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
          onLoad={(iframe) => [
            listenForPlayerDiedScores(iframe, "31 Nights", THIRTY_ONE_NIGHTS_URL),
            sendSessionWhenReady(iframe, THIRTY_ONE_NIGHTS_URL),
          ]}
        />
      ),
    },
    // Godot party game: 1-4 kids (bots fill the street) race for candy; only candy
    // carried home counts. Online play goes through the shared Wayside relay. A
    // finished night's best local haul comes back as PLAYER_DIED (practice nights don't);
    // it asks for the session (unityReady) to offer the player's username as their name.
    {
      name: "Trick or Treat Rush",
      added: "2026-10-04T15:29:21-06:00",
      cartridge: {
        color: "#ff8a1f",
        tagline: "Only the candy you bring home counts.",
        font: { family: "Baloo 2", weight: 800 },
        about: { released: "2026", players: "1-4 local · online", genre: "Party / push-your-luck", developer: "perhapsJohn" },
        backNote: "Bank it before the dog gets you.",
      },
      videoUrl: `${RECORDINGS}/TrickOrTreatRush.mp4`,
      game: (
        <GameRenderer
          title="Trick or Treat Rush"
          url={TRICK_OR_TREAT_RUSH_URL}
          desktopAspectRatio={16 / 9}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
          onLoad={(iframe) => [
            listenForPlayerDiedScores(iframe, "Trick or Treat Rush", TRICK_OR_TREAT_RUSH_URL),
            sendSessionWhenReady(iframe, TRICK_OR_TREAT_RUSH_URL),
          ]}
        />
      ),
    },
    // Godot .io game: lead a line of trick-or-treaters, cut off other gangs so they scatter into
    // candy. Solo with bots or online rooms. Score: the night's candy (stash + haul) at midnight.
    {
      name: "Trick or Treat .io",
      added: "2026-10-04T15:29:21-06:00",
      cartridge: {
        color: "#ef8a2b",
        tagline: "Grow your gang. Cut off the big kids.",
        font: { family: "Permanent Marker" },
        about: { released: "2026", players: "1-8 online", genre: ".io", developer: "perhapsJohn" },
        backNote: "Stash at home before midnight.",
      },
      videoUrl: `${RECORDINGS}/TrickOrTreatIo.mp4`,
      game: (
        <GameRenderer
          title="Trick or Treat .io"
          url={TRICK_OR_TREAT_IO_URL}
          desktopAspectRatio={16 / 9}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
          onLoad={(iframe) => [
            listenForPlayerDiedScores(iframe, "Trick or Treat .io", TRICK_OR_TREAT_IO_URL),
            sendSessionWhenReady(iframe, TRICK_OR_TREAT_IO_URL),
          ]}
        />
      ),
    },
    // Godot voxel stealth: review every lawn on the list (squat in the orange ring), stay out of
    // sight, slip out the gate. Or play the humans and catch the dogs. Score: a finished Paper
    // Route's total (five yards in a row on three catches), 0-100,000.
    {
      name: "Lawn Order",
      added: "2026-10-04T15:29:21-06:00",
      earlyAccess: true,
      cartridge: {
        color: "#5fb84a",
        tagline: "A small dog. A big grudge. Very nice lawns.",
        font: { family: "Sniglet", weight: 800 },
        about: { released: "2026", players: "1-4 online", genre: "Stealth", developer: "perhapsJohn" },
        backNote: "Hold still in the hedge.",
      },
      videoUrl: `${RECORDINGS}/LawnOrder.mp4`,
      game: (
        <GameRenderer
          title="Lawn Order"
          url={LAWN_ORDER_URL}
          desktopAspectRatio={16 / 9}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
          onLoad={(iframe) => [
            listenForPlayerDiedScores(iframe, "Lawn Order", LAWN_ORDER_URL),
            sendSessionWhenReady(iframe, LAWN_ORDER_URL),
          ]}
        />
      ),
    },
    // Godot tower defence (candy-coloured sheet ghosts down a graveyard path, spooks to stop them). Score: the last round cleared on a single-player run
    // (a Medium win is 60, Hard 80, Impoppable 100; freeplay keeps counting, capped at 200).
    {
      name: "Boo Pop TD",
      added: "2026-10-04T15:29:21-06:00",
      cartridge: {
        color: "#ff8a1f",
        tagline: "Pop every boo before the lanterns go out.",
        font: { family: "Cormorant", weight: 700 },
        about: { released: "2026", players: "1 player · co-op 2-4 · versus online", genre: "Tower defence", developer: "perhapsJohn" },
        backNote: "Keep one lantern lit.",
      },
      videoUrl: `${RECORDINGS}/BooPopTD.mp4`,
      game: (
        <GameRenderer
          title="Boo Pop TD"
          url={BOO_POP_TD_URL}
          desktopAspectRatio={16 / 9}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
          onLoad={(iframe) => [
            listenForPlayerDiedScores(iframe, "Boo Pop TD", BOO_POP_TD_URL),
            sendSessionWhenReady(iframe, BOO_POP_TD_URL),
          ]}
        />
      ),
    },
    // Godot photo safari: one ride down a county road = one run; Dr. Marsh's report total
    // (the run's case points) comes back as PLAYER_DIED. CB Rally results are never sent.
    {
      name: "Cryptid Snap",
      added: "2026-10-04T15:29:21-06:00",
      cartridge: {
        color: "#ff4f9a",
        tagline: "Thirty-six exposures, one county road, something in the headlights.",
        font: { family: "Bungee" },
        about: { released: "2026", players: "1 player · online CB Rally 2-4", genre: "Photo safari", developer: "perhapsJohn" },
        backNote: "Dead centre. Don't flinch.",
      },
      videoUrl: `${RECORDINGS}/CryptidSnap.mp4`,
      game: (
        <GameRenderer
          title="Cryptid Snap"
          url={CRYPTID_SNAP_URL}
          desktopAspectRatio={16 / 9}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
          onLoad={(iframe) => [
            listenForPlayerDiedScores(iframe, "Cryptid Snap", CRYPTID_SNAP_URL),
            sendSessionWhenReady(iframe, CRYPTID_SNAP_URL),
          ]}
        />
      ),
    },
    // Godot kart racer: monsters and cryptids on 16 haunted tracks, Grand Prix / Time Trial /
    // VS / Lantern Battle, 1-4 on one screen or online by race code. Score: player 1's points
    // over a four-race Grand Prix (15 for a win, 60 at most).
    {
      name: "Kart-o'-Lantern",
      added: "2026-10-04T15:29:21-06:00",
      earlyAccess: true,
      cartridge: {
        color: "#ff7a1a",
        tagline: "Count Vlad sulks for a full lap if you pass him.",
        font: { family: "Rubik Wet Paint" },
        about: { released: "2026", players: "1-4 local, online by room code", genre: "Kart racing", developer: "perhapsJohn" },
        backNote: "Most points after four races takes the Golden Lantern.",
      },
      videoUrl: `${RECORDINGS}/KartOLantern.mp4`,
      game: (
        <GameRenderer
          title="Kart-o'-Lantern"
          url={KART_O_LANTERN_URL}
          desktopAspectRatio={16 / 9}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
          onLoad={(iframe) => [
            listenForPlayerDiedScores(iframe, "Kart-o'-Lantern", KART_O_LANTERN_URL),
            sendSessionWhenReady(iframe, KART_O_LANTERN_URL),
          ]}
        />
      ),
    },
    // Godot platform fighter: twenty-five monsters on haunted stages, Versus for 1-4 on one
    // screen, Classic, Events, Bonus courses and online rooms. Score: one Classic run (the
    // Trick or Treat Trail, seven fights) when it ends, cleared or given up; 125,500 at most.
    {
      name: "Graveyard Smash 3D",
      added: "2026-10-04T15:29:21-06:00",
      earlyAccess: true,
      cartridge: {
        color: "#6b3fa0",
        tagline: "Seven fights down the Trick or Treat Trail, then a giant at the Witching Hour.",
        font: { family: "Creepster" },
        about: { released: "2026", players: "1-4 local, online by room code", genre: "Platform fighter", developer: "perhapsJohn" },
        backNote: "Faster KOs and less damage taken score more candy.",
      },
      videoUrl: `${RECORDINGS}/GraveyardSmash3D.mp4`,
      game: (
        <GameRenderer
          title="Graveyard Smash 3D"
          url={GRAVEYARD_SMASH_3D_URL}
          desktopAspectRatio={16 / 9}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
          onLoad={(iframe) => [
            listenForPlayerDiedScores(iframe, "Graveyard Smash 3D", GRAVEYARD_SMASH_3D_URL),
            sendSessionWhenReady(iframe, GRAVEYARD_SMASH_3D_URL),
          ]}
        />
      ),
    },
    // Godot co-op kitchen: 1-4 monsters brew potions for impatient callers (21 kitchens in 7
    // worlds, Daily Brew, Brew-off, Rush Night with up to 30 brewers, Gremlins), online by room
    // code or with bot helpers. Score: the crew's coins in one Endless Night run (until the
    // third caller walks out); 200,000 at most.
    {
      name: "Overbrewed",
      added: "2026-10-04T21:00:00-05:00",
      earlyAccess: true,
      cartridge: {
        color: "#5fbf3a",
        tagline: "Chop the newt eyes. Watch the cauldron. Wash the flask, there are only four.",
        font: { family: "Rubik Wet Paint" },
        about: { released: "2026", players: "1-4 local, online by room code, up to 30 with bots", genre: "Co-op cooking chaos", developer: "perhapsJohn" },
        backNote: "Endless Night counts coins until the third caller walks out.",
      },
      videoUrl: `${RECORDINGS}/Overbrewed.mp4`,
      game: (
        <GameRenderer
          title="Overbrewed"
          url={OVERBREWED_URL}
          desktopAspectRatio={16 / 9}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
          onLoad={(iframe) => [
            listenForPlayerDiedScores(iframe, "Overbrewed", OVERBREWED_URL),
            sendSessionWhenReady(iframe, OVERBREWED_URL),
          ]}
        />
      ),
    },
    // Godot dungeon crawler in the spirit of Gauntlet Legends: 1-4 costumed heroes against
    // endless ghouls (five realms with bosses, Endless Crypt, Daily Descent, Horde Night,
    // Candy Clash, Boss Rush), online by room code or with bot friends. Score: an Endless
    // Crypt run's last floor score (coins carried down, kills and haunts on that floor,
    // 500 a floor below the first), sent when the souls run out or the run is quit after
    // floor 1; 500,000 at most.
    {
      name: "Ghauntlet",
      added: "2026-10-04T22:45:00-05:00",
      earlyAccess: true,
      cartridge: {
        color: "#ff7a1a",
        tagline: "Candy keeps them alive. Somebody always shoots the candy.",
        font: { family: "Cormorant Garamond", weight: 700 },
        about: { released: "2026", players: "1-4 players, online or with bots", genre: "Dungeon crawler", developer: "perhapsJohn" },
        backNote: "Endless Crypt counts until the souls run out. 500 a floor.",
      },
      videoUrl: `${RECORDINGS}/Ghauntlet.mp4`,
      game: (
        <GameRenderer
          title="Ghauntlet"
          url={GHAUNTLET_URL}
          desktopAspectRatio={16 / 9}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
          onLoad={(iframe) => [
            listenForPlayerDiedScores(iframe, "Ghauntlet", GHAUNTLET_URL),
            sendSessionWhenReady(iframe, GHAUNTLET_URL),
          ]}
        />
      ),
    },
    {
      name: "Deep Time",
      earlyAccess: true,
      cartridge: {
        color: "#4d5e3a",
        tagline: "Steal dinosaur eggs. Make quota. Buy hats.",
        font: { family: "VT323" },
        about: { released: "2026", players: "Single player", genre: "Prehistoric heist horror", developer: "scarbone98" },
        backNote: "It can't see you. Stand still.",
      },
      videoUrl: `${RECORDINGS}/DeepTime.mp4`,
      hasLeaderboard: false,
      game: (
        <GameRenderer
          title="Deep Time"
          url={DEEP_TIME_URL}
          desktopAspectRatio={16 / 9}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
        />
      ),
    },
    // --- Secret: in testing, only on the shelf once you've typed HALLOW into WaysideOS.
    // Godot Metroidvania. Sent the player's session so it can fetch their avatar look:
    // the title screen offers "you" alongside the four kids. No scores yet.
    {
      name: "Hallow Deep",
      added: "2026-10-03T16:48:17-07:00",
      secret: true,
      cartridge: {
        color: "#3a1f4d",
        tagline: "Find Rowan. Find the seed. Don't breathe too loud.",
        font: { family: "Press Start 2P" },
        about: { released: "2026", players: "Single player", genre: "Metroidvania", developer: "scarbone98" },
        backNote: "Pick a kid, or go down as yourself.",
      },
      videoUrl: `${RECORDINGS}/HallowDeep.mp4`,
      hasLeaderboard: false,
      game: (
        <GameRenderer
          title="Hallow Deep"
          url={HALLOW_DEEP_URL}
          desktopAspectRatio={16 / 9}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
          onLoad={(iframe) => sendSessionWhenReady(iframe, HALLOW_DEEP_URL)}
        />
      ),
    },
    // Out of early access 2026-10-13: toys he plays with each in his own way, balloons that
    // lift him, head rubs, tricks, a pencil that draws lines into his room.
    {
      name: "BOB",
      added: "2026-10-13T14:30:00-06:00",
      cartridge: {
        color: "#f4f1e8",
        tagline: "A stick figure in a white room. Give him toys, balloons and a rub on the head.",
        font: { family: "Patrick Hand" },
        about: { released: "2026", players: "Single player", genre: "Virtual pet sandbox", developer: "sclondon" },
        backNote: "Three balloons and he flies.",
      },
      videoUrl: "/game-recordings/BOB.mp4",
      hasLeaderboard: false,
      game: (
        <GameRenderer
          title="BOB"
          url={BOB_URL}
          allow="accelerometer; gyroscope"
          desktopAspectRatio={16 / 9}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
        />
      ),
    },
    // A toy, no score: spin the Earth, plot journeys that play out as red travel lines,
    // and set its weather (clouds, wind, hurricanes, lightning, aurora) and its sun.
    {
      name: "Atlas",
      added: "2026-10-21T18:45:00-06:00",
      availableOnMobile: true,
      cartridge: {
        color: "#d9a441",
        tagline: "Spin the Earth. Plot a journey. Follow the red line.",
        font: { family: "Libre Baskerville", weight: 700 },
        about: { released: "2026", players: "Single player", genre: "Globe toy", developer: "sclondon" },
        backNote: "Press GO and the plane takes the long way round.",
      },
      videoUrl: "/game-recordings/Atlas.mp4",
      hasLeaderboard: false,
      game: (
        <GameRenderer
          title="Atlas"
          url={ATLAS_URL}
          desktopAspectRatio={16 / 9}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
        />
      ),
    },
    // A 3D collect-a-thon, no score yet: a raccoon with tail moves on a Pacific Northwest hill.
    // Desktop first (keys or a pad); food to find and lost raccoons to bring home in four zones.
    {
      name: "Ringtail",
      added: "2026-11-02T13:37:00-07:00",
      earlyAccess: true,
      cartridge: {
        color: "#6f8f3a",
        tagline: "Raid the bins. Spin your tail. Bring the lost kits home.",
        font: { family: "Luckiest Guy" },
        about: { released: "2026", players: "Single player", genre: "3D platformer", developer: "sclondon" },
        backNote: "Push the stick all the way to run on all fours.",
      },
      videoUrl: "/game-recordings/Ringtail.mp4",
      hasLeaderboard: false,
      game: (
        <GameRenderer
          title="Ringtail"
          url={RINGTAIL_URL}
          desktopAspectRatio={16 / 9}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
        />
      ),
    },
    // A lounge, no score: postcards to scenic places to stand in and look around: an autumn
    // wood, a Hawaiian beach club, a night club and an Italian harbour cafe.
    {
      name: "Lounge",
      added: "2026-10-26T02:20:00-06:00",
      availableOnMobile: true,
      cartridge: {
        color: "#c9782e",
        tagline: "Pick a postcard. Stand somewhere beautiful and look around.",
        font: { family: "Cormorant Garamond", weight: 700 },
        about: { released: "2026", players: "Single player", genre: "Lounge", developer: "sclondon" },
        backNote: "An autumn wood, a beach club at sunset, a night club and a harbour cafe. More stops coming down the line.",
      },
      videoUrl: "/game-recordings/ScenicRoute.mp4",
      hasLeaderboard: false,
      game: (
        <GameRenderer
          title="Lounge"
          url={SCENIC_ROUTE_URL}
          desktopAspectRatio={16 / 9}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
        />
      ),
    },
    {
      name: "Snow Globe",
      featured: 1,
      earlyAccess: true,
      cartridge: {
        color: "#8fc9e8",
        tagline: "Build a snow globe, then shake it.",
        font: { family: "Mountains of Christmas", weight: 700 },
        about: { released: "2026", players: "Single player", genre: "Toy sandbox", developer: "sclondon" },
      },
      videoUrl: `${RECORDINGS}/SnowGlobe.mp4`,
      hasLeaderboard: false,
      game: (
        <GameRenderer
          title="Snow Globe"
          url={SNOW_GLOBE_URL}
          allow="accelerometer; gyroscope"
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
        />
      ),
    },
    {
      name: "Breedable Monsters",
      earlyAccess: true,
      cartridge: {
        color: "#3fc6c9",
        tagline: "Breed polymons, sell them, save the lab.",
        font: { family: "Share Tech Mono" },
        about: { released: "2026", players: "Single player", genre: "Breeding sim", developer: "sclondon" },
      },
      videoUrl: `${RECORDINGS}/BreedableMonsters.mp4`,
      // Right-drag to orbit and drag-and-drop between tanks need a mouse
      availableOnMobile: false,
      hasLeaderboard: false,
      game: (
        <GameRenderer
          title="Breedable Monsters"
          url={BREEDABLE_MONSTERS_URL}
          desktopAspectRatio={16 / 9}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
        />
      ),
    },
    {
      name: "The Simulatrix",
      cartridge: {
        color: "#3de0c4",
        tagline: "A pocket physics lab. Poke the universe.",
        font: { family: "Orbitron", weight: 700 },
        about: { released: "2026", players: "Single player", genre: "Physics sandbox", developer: "sclondon" },
      },
      videoUrl: `${RECORDINGS}/Simulatrix.mp4`,
      hasLeaderboard: false,
      game: (
        <GameRenderer
          title="The Simulatrix"
          url={SIMULATRIX_URL}
          desktopAspectRatio={16 / 9}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
        />
      ),
    },
    {
      name: ORIGINAL_EIGHT_BIT_EVIL,
      cartridge: {
        color: "#9e2f2a",
        tagline: "Where it all began.",
        font: { family: "Silkscreen" },
        about: { released: "Before 2024", players: "Single player", genre: "Retro action", developer: "sclondon + scarbone98" },
        backNote: "Where it all began. Mine, 1986 - J.",
      },
      videoUrl: `${RECORDINGS}/8BitEvil.mp4`,
      game: (
        <Suspense fallback={<LoadingSpinner />}>
          <EightBitEvil
            onLoad={(gameInstance: GameInstance) => {
              if (!(window as CustomWindow).customFunctions) {
                (window as CustomWindow).customFunctions = {};
              }

              if ((window as CustomWindow).customFunctions) {
                ((window as CustomWindow).customFunctions ??= {}).onDeath =
                  async (score: number) => {
                    await submitArcadeScore("8 Bit Evil", score);
                  };
              }

              return () => {
                gameInstance?.destroy?.(true);
                (window as CustomWindow).customFunctions = {};
              };
            }}
          />
        </Suspense>
      ),
    },
    {
      name: "Jack O'Lantern",
      cartridge: {
        color: "#f07a1f",
        tagline: "Grow it, carve it, light it up.",
        font: { family: "Butcherman" },
        about: { released: "2026", players: "Single player", genre: "Pumpkin carving", developer: "sclondon" },
        backNote: "Mirror on for matching eyes.",
      },
      videoUrl: `${RECORDINGS}/JackOLanternForest.mp4`,
      hasLeaderboard: false,
      game: (
        <GameRenderer
          title="Jack O'Lantern"
          url={JACK_O_LANTERN_URL}
          desktopAspectRatio={16 / 9}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
        />
      ),
    },
    // On the shelf for everyone 2026-10-14. Posts PLAYER_DIED with the score when the saucer is shot down.
    {
      name: "Close Encounters",
      added: "2026-10-13T23:30:00-06:00",
      availableOnMobile: true,
      // (its own SCORES and QUIT buttons on its title, and QUIT TO MENU when paused)
      hideToolbar: true,
      cartridge: {
        color: "#7fd38a",
        tagline: "Beam me up, Scotty.",
        font: { family: "Special Elite" },
        about: { released: "2026", players: "1-4 · online", genre: "Arcade", developer: "sclondon" },
        backNote: "Six ships. Fly alone, or up to four together.",
      },
      videoUrl: "/game-recordings/CloseEncounters.mp4",
      game: (
        <GameRenderer
          title="Close Encounters"
          url={CLOSE_ENCOUNTERS_URL}
          desktopAspectRatio={16 / 9}
          reservedVerticalSpace={0}
          onLoad={(iframe) =>
            listenForPlayerDiedScores(iframe, "Close Encounters", CLOSE_ENCOUNTERS_URL)
          }
        />
      ),
    },    // Out of testing 2026-10-13: on the shelf for everyone. Posts PLAYER_DIED with an endless
    // run's score, or ten times the most mass a player had in an arena round.
    {
      name: "Liquid Metal",
      added: "2026-10-13T03:00:00-06:00",
      cartridge: {
        color: "#aeb9c8",
        tagline: "Mercury, made of liquid metal, on the Crystaliens' black sand moon. Fight the arena for mass or run the ring.",
        font: { family: "Audiowide" },
        about: { released: "2026", players: "1 · online arena", genre: "Runner", developer: "sclondon" },
        backNote: "The arena is online: most mass wins the round.",
      },
      videoUrl: "/game-recordings/LiquidMetal.mp4",
      game: (
        <GameRenderer
          title="Liquid Metal"
          url={LIQUID_METAL_URL}
          desktopAspectRatio={16 / 9}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
          onLoad={(iframe) =>
            listenForPlayerDiedScores(iframe, "Liquid Metal", LIQUID_METAL_URL)
          }
        />
      ),
    },
    // --- Secret: only on the shelf once you've typed POTION into WaysideOS.
    // Posts PLAYER_DIED with the coins taken over every night when a night's takings fall short.
    {
      name: "Cauldron",
      added: "2026-10-24T15:00:00-06:00",
      availableOnMobile: true,
      videoUrl: "/game-recordings/Cauldron.mp4",
      secret: true,
      cartridge: {
        color: "#8a55c8",
        tagline: "Hubble bubble, toil and trouble: brew them right and brew them double!",
        font: { family: "Fredoka" },
        about: { released: "2026", players: "1 player", genre: "Potion brewing", developer: "sclondon" },
        backNote: "They only say the name. The book has the rest. Stir it till it poofs, and watch her drink it.",
      },
      game: (
        <GameRenderer
          title="Cauldron"
          url={CAULDRON_URL}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
          onLoad={(iframe) =>
            listenForPlayerDiedScores(iframe, "Cauldron", CAULDRON_URL)
          }
        />
      ),
    },
    // A small toy of a game. No scores.
    {
      name: "Mouse in the House",
      added: "2026-11-22T14:00:00-07:00",
      availableOnMobile: true,
      videoUrl: "/game-recordings/MouseInTheHouse.mp4",
      featured: 3,
      hasLeaderboard: false,
      cartridge: {
        color: "#b3261e",
        tagline: "Find the cookies. Mind the cat.",
        font: { family: "Fredoka" },
        about: { released: "2026", players: "Single player", genre: "Adventure", developer: "sclondon" },
        backNote: "If the cat stares, run. It can't fit under the stove, the fridge or the table.",
      },
      game: (
        <GameRenderer
          title="Mouse in the House"
          url={MOUSE_IN_THE_HOUSE_URL}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
        />
      ),
    },
    // --- A toy: every animal from Gulp, to watch swim. No scores.
    {
      name: "Fish Viewer",
      added: "2026-11-23T14:00:00-07:00",
      availableOnMobile: true,
      videoUrl: "/game-recordings/FishViewer.mp4",
      hasLeaderboard: false,
      cartridge: {
        color: "#1b6fa8",
        tagline: "Pick any sea creature and watch it swim.",
        font: { family: "Fredoka" },
        about: { released: "2026", players: "1 player", genre: "Toy", developer: "sclondon" },
        backNote: "158 kinds, from guppies to blue whales. Drag to look around, pinch to zoom.",
      },
      game: (
        <GameRenderer
          title="Fish Viewer"
          url={FISH_VIEWER_URL}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
        />
      ),
    },
    // --- Penguins skating on little planets. Scores: the best single combo.
    {
      name: "Waddle Waltz",
      added: "2026-12-19T16:00:00-07:00",
      availableOnMobile: true,
      videoUrl: "/game-recordings/WaddleWaltz.mp4",
      featured: 4,
      hasLeaderboard: true,
      cartridge: {
        color: "#8fc7e8",
        tagline: "Skate the pond. Jump, spin, glide.",
        font: { family: "Fredoka" },
        about: { released: "2026", players: "1 player", genre: "Skating", developer: "sclondon" },
        backNote: "Jump again as you land: double, then triple. Chain tricks for a combo.",
      },
      game: (
        <GameRenderer
          title="Waddle Waltz"
          url={WADDLE_WALTZ_URL}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
          onLoad={(iframe) =>
            listenForPlayerDiedScores(iframe, "Waddle Waltz", WADDLE_WALTZ_URL)
          }
        />
      ),
    },
    // --- Space trading between the planets. No scores.
    {
      name: "Sirocco",
      added: "2026-12-19T17:00:00-07:00",
      availableOnMobile: true,
      videoUrl: "/game-recordings/Sirocco.mp4",
      hasLeaderboard: false,
      cartridge: {
        color: "#d9822b",
        tagline: "Buy low, sell high, between the planets.",
        font: { family: "Fredoka" },
        about: { released: "2026", players: "1 player", genre: "Trading", developer: "sclondon" },
        backNote: "test area",
      },
      game: (
        <GameRenderer
          title="Sirocco"
          url={SIROCCO_URL}
          desktopAspectRatio={16 / 9}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
        />
      ),
    },
    // --- A sand worm in an online desert. No scores.
    {
      name: "Wormrider",
      added: "2026-12-20T18:56:00-07:00",
      availableOnMobile: true,
      videoUrl: "/game-recordings/Wormrider.mp4",
      featured: 5,
      hasLeaderboard: false,
      cartridge: {
        color: "#c98a4b",
        tagline: "Be the sand worm. Eat and grow.",
        font: { family: "Fredoka" },
        about: { released: "2026", players: "Online, up to 10", genre: "Eat and grow", developer: "sclondon" },
        backNote: "Swipe to steer. Flick up to breach, down to dive.",
      },
      game: (
        <GameRenderer
          title="Wormrider"
          url={WORMRIDER_URL}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
        />
      ),
    },
    // --- Keeps your cocktails, on your account. A page of its own (/tiki-bar), opened here. No scores.
    {
      name: "Tiki Bar",
      added: "2026-12-26T18:00:00-07:00",
      availableOnMobile: true,
      videoUrl: "/game-recordings/TikiBar.mp4",
      hasLeaderboard: false,
      cartridge: {
        color: "#c8452f",
        tagline: "Keep your favourite cocktails.",
        font: { family: "Fredoka" },
        about: { released: "2026", players: "1 player", genre: "Toy", developer: "sclondon" },
      },
      game: (
        <GameRenderer
          title="Tiki Bar"
          url="/tiki-bar"
          desktopAspectRatio={16 / 9}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
        />
      ),
    },
    // --- Early access: a pond whose food web you steer. No scores.
    {
      name: "Pond",
      added: "2026-12-26T17:45:00-07:00",
      availableOnMobile: true,
      earlyAccess: true,
      videoUrl: "/game-recordings/Pond.mp4",
      hasLeaderboard: false,
      cartridge: {
        color: "#3f8f6b",
        tagline: "Add a species, change the weather, and watch the pond react.",
        font: { family: "Fredoka" },
        about: { released: "2026", players: "1 player", genre: "Simulation", developer: "sclondon" },
        backNote: "Algae, plants, snails, larvae, frogs, fish and herons. Drag to turn the pond, pinch to zoom.",
      },
      game: (
        <GameRenderer
          title="Pond"
          url={POND_URL}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
        />
      ),
    },
    // --- Early access: ninja star throwing, portrait, phone first. No scores.
    {
      name: "Ninja Star",
      added: "2026-12-27T20:30:00-07:00",
      availableOnMobile: true,
      earlyAccess: true,
      videoUrl: "/game-recordings/NinjaStar.mp4",
      hasLeaderboard: false,
      cartridge: {
        color: "#2b3a8c",
        tagline: "Flick stars at paper ninjas.",
        font: { family: "Bangers" },
        about: { released: "2026", players: "1 player", genre: "Action", developer: "sclondon" },
        backNote: "Flick to throw, bend the flick to curve. Draw a circle or a zigzag to use a scroll.",
      },
      game: (
        <GameRenderer
          title="Ninja Star"
          url={NINJA_STAR_URL}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
        />
      ),
    },
    // Early access: solo against computer penguins, or online rooms for up to eight. No scores.
    {
      name: "Fish & Slips",
      added: "2026-10-13T00:30:00-06:00",
      videoUrl: "/game-recordings/FishAndSlips.mp4",
      featured: 2,
      earlyAccess: true,
      cartridge: {
        color: "#7fd0f0",
        tagline: "Belly down, race the mountain. Solo or online.",
        font: { family: "Fredoka" },
        about: { released: "2026", players: "1-8 players, online", genre: "Racing", developer: "sclondon" },
        backNote: "Grand Prix or single races, solo or online.",
      },
      hasLeaderboard: false,
      game: (
        <GameRenderer
          title="Fish & Slips"
          url={PENGUIN_SLIDE_URL}
          desktopAspectRatio={16 / 9}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
          onLoad={(iframe) => sendNameWhenAsked(iframe, PENGUIN_SLIDE_URL)}
        />
      ),
    },
    // --- Secret: in testing, only on the shelf once you've typed VALLEY into WaysideOS.
    // Keyboard and mouse (or a gamepad) only: it has no touch controls yet. No scores.
    {
      name: "October Valley",
      added: "2026-10-07T00:30:00-06:00",
      videoUrl: "/game-recordings/OctoberValley.mp4",
      secret: true,
      earlyAccess: true,
      cartridge: {
        color: "#e0702a",
        tagline: "8 Bit Evil in 3D. Find the altar, beat the boss.",
        font: { family: "Press Start 2P" },
        about: { released: "2026", players: "1-4 players, co-op", genre: "Survival", developer: "sclondon" },
        backNote: "test area",
      },
      hasLeaderboard: false,
      game: (
        <GameRenderer
          title="October Valley"
          url={OCTOBER_VALLEY_URL}
          desktopAspectRatio={16 / 9}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
        />
      ),
    },
    // Roguelike Space Invaders on a tabletop diorama of Denver. A full release since 2026-10-27
    // (it was a secret, DENVS, in testing); no scores yet.
    {
      name: "Denver Vs The Universe",
      added: "2026-10-27T12:00:00-06:00",
      videoUrl: "/game-recordings/DenverVsTheUniverse.mp4",
      cartridge: {
        color: "#8a3fd6",
        tagline: "Aliens over the Mile High City. Hold the diorama.",
        font: { family: "Bungee" },
        about: { released: "2026", players: "Single player", genre: "Roguelike shooter", developer: "sclondon" },
        backNote: "A tabletop Denver, and everything the universe can throw at it.",
      },
      hasLeaderboard: false,
      game: (
        <GameRenderer
          title="Denver Vs The Universe"
          url={DENVER_VS_URL}
          desktopAspectRatio={16 / 9}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
        />
      ),
    },
    // --- Secret: in testing, only on the shelf once you've typed OUTSIDE into WaysideOS.
    // Nothing to score: a boy, a torch-lit pyramid, its puzzles and its mummy.
    {
      name: "Outside",
      added: "2026-10-07T15:00:00-06:00",
      videoUrl: "/game-recordings/Outside.mp4",
      secret: true,
      earlyAccess: true,
      cartridge: {
        color: "#9c2a22",
        tagline: "A boy in a red shirt. A pyramid. Something wakes.",
        font: { family: "Cormorant Garamond", weight: 600 },
        about: { released: "2026", players: "Single player", genre: "Platformer", developer: "sclondon" },
        backNote: "test area",
      },
      hasLeaderboard: false,
      game: (
        <GameRenderer
          title="Outside"
          url={OUTSIDE_URL}
          desktopAspectRatio={16 / 9}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
        />
      ),
    },
    // On the shelf for everyone. A music toy: play notes, loop them, layer instruments.
    // Nothing to score; a loop can be sent to the radio on the station's bench.
    {
      name: "One Man Band",
      added: "2026-10-13T13:00:00-06:00",
      availableOnMobile: true,
      videoUrl: "/game-recordings/OneManBand.mp4",
      cartridge: {
        color: "#7446ad",
        tagline: "Five notes. Twelve instruments. One very wide grin.",
        font: { family: "Rye" },
        about: { released: "2026", players: "Single player", genre: "Music", developer: "sclondon" },
        backNote: "He knows three tunes.",
      },
      hasLeaderboard: false,
      game: (
        <GameRenderer
          title="One Man Band"
          url={ONE_MAN_BAND_URL}
          desktopAspectRatio={16 / 9}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
          onLoad={(iframe) => listenForBandSongs(iframe, ONE_MAN_BAND_URL)}
        />
      ),
    },
    // --- Secret: in testing, only on the shelf once you've typed WIND into WaysideOS.
    // Nothing to score yet: a glider, the clouds, and the airships to fly among.
    {
      name: "Daughter Of The Wind",
      added: "2026-10-08T11:30:00-06:00",
      videoUrl: "/game-recordings/DaughterOfTheWind.mp4",
      secret: true,
      earlyAccess: true,
      cartridge: {
        color: "#3f7fd6",
        tagline: "A white glider. A sea of clouds. Ships of iron.",
        font: { family: "Cormorant Garamond", weight: 600 },
        about: { released: "2026", players: "Single player", genre: "Flying", developer: "sclondon" },
        backNote: "test area",
      },
      hasLeaderboard: false,
      game: (
        <GameRenderer
          title="Daughter Of The Wind"
          url={DAUGHTER_OF_THE_WIND_URL}
          desktopAspectRatio={16 / 9}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
        />
      ),
    },
    // Secret: on the shelf once FROG is typed into WaysideOS. No score: a music visualiser with a camera desk.
    {
      name: "Frogulizer",
      added: "2026-10-27T13:58:00-06:00",
      videoUrl: "/game-recordings/Frogulizer.mp4",
      secret: true,
      availableOnMobile: true,
      cartridge: {
        color: "#c8432b",
        tagline: "A frog band on a riverboat. Point the camera and film the dance.",
        font: { family: "Rye", weight: 400 },
        about: { released: "2026", players: "Single player", genre: "Music visualiser", developer: "sclondon" },
        backNote: "camera desk",
      },
      hasLeaderboard: false,
      game: (
        <GameRenderer
          title="Frogulizer"
          url={FROGULIZER_URL}
          desktopAspectRatio={16 / 9}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
        />
      ),
    },
    // --- Secret: in testing, only on the shelf once you've typed EVILV2 into WaysideOS.
    // It's sent the player's session for its own save (/8bitevilreturns/v2/save), which
    // never touches the Unity game's silver and unlocks. No scores while it's in testing.
    {
      name: "8 Bit Evil Returns V2",
      added: "2026-10-02T17:20:18-07:00",
      secret: true,
      cartridge: {
        color: "#7a2fd6",
        tagline: "The pixel nightmare, rebuilt. Survive the horde.",
        font: { family: "Press Start 2P" },
        about: { released: "2026", players: "Multiplayer", genre: "Survival", developer: "scarbone98" },
        backNote: "test area",
      },
      videoUrl: `${RECORDINGS}/8BitEvilReturnsV2.mp4`,
      hasLeaderboard: false,
      game: (
        <GameRenderer
          title="8 Bit Evil Returns V2"
          url={EIGHT_BIT_EVIL_RETURNS_V2_URL}
          reservedVerticalSpace={GAME_TOOLBAR_HEIGHT}
          onLoad={(iframe) => {
            const stopSession = sendSessionWhenReady(iframe, EIGHT_BIT_EVIL_RETURNS_V2_URL);
            const stopShare = shareRoomLinks(iframe, EIGHT_BIT_EVIL_RETURNS_V2_URL);
            return () => {
              stopSession();
              stopShare();
            };
          }}
        />
      ),
    },
    {
      name: "???",
      cartridge: {
        color: "#3a2a5c",
        tagline: "ERROR READING CARTRIDGE",
        backTape: "0ct0VL",
        font: { family: "Creepster" },
        about: { released: "UNKNOWN", players: "UNKNOWN", genre: "UNKNOWN", developer: "UNKNOWN" },
      },
      // There's no video: the cabinet draws this one's screen live (ArcadeV2/mysteryScreen.ts).
      // The URL is only there to find its label picture, stills/Mystery.jpg.
      videoUrl: `${RECORDINGS}/Mystery.mp4`,
      hasLeaderboard: false,
      // Off the shelf until it's bought at the station's ticket counter (station/things/Carts.tsx)
      secret: true,
      special: "mystery",
      game: null,
    },
  ];
  // Secret carts with a WaysideOS code sit in the LOCKED group until it's typed on this device;
  // ones bought at the ticket counter stay off the shelf until then. The shelf runs
  // group by group, the featured games in their own order and the rest alphabetically
  // (Shuffle leads the finished games, "???" ends them)
  const edge = (game: MachineData) => (game.special === "shuffle" ? -1 : game.special === "mystery" ? 1 : 0);
  const codeCarts = Object.values(SECRET_CARTS);
  const favourites = favouriteCarts();
  return games
    .filter((game) => !game.secret || unlocked.includes(game.name) || codeCarts.includes(game.name))
    .map((game): MachineData => (game.secret && !unlocked.includes(game.name) ? { ...game, special: "locked" } : game))
    .map((game) => (favourites.includes(game.name) ? { ...game, favourite: true } : game))
    .sort((a, b) => shelfGroupOf(a) - shelfGroupOf(b) || byFeatured(a, b) || edge(a) - edge(b) || byName(a, b));
}

// The shelf's groups, left to right, with a wider gap between one and the next: the featured games, the favourites, the cassette
// carts (things to do), new games (finished ones, or early access with newShelf, for their first day or a day after an update), the finished games
// ("???" among them), early access, and the locked ones
export function shelfGroupOf(game: MachineData) {
  if (game.featured) return -2;
  if (game.favourite) return -1;
  if (game.special === "mystery") return 2;
  if (game.special === "locked") return 4;
  if (game.earlyAccess) return onNewShelf(game) ? 1 : 3;
  if (game.cartridge.cassette) return 0;
  return onNewShelf(game) ? 1 : 2;
}

// The featured games' order (every other game counts as level)
export function byFeatured(a: MachineData, b: MachineData) {
  return (a.featured ?? 0) - (b.featured ?? 0);
}

// Alphabetical order, leaving a leading "The" out of it and counting 2 before 10
export function byName(a: MachineData, b: MachineData) {
  const key = (game: MachineData) => game.name.replace(/^the /i, "");
  return key(a).localeCompare(key(b), undefined, { numeric: true, sensitivity: "base" });
}

// Shuffle's pick: any real game in the list (on phones, the list already
// leaves out the ones that need a desktop)
export function pickShuffleGame(games: MachineData[]) {
  const playable = games.filter((game) => !game.special);
  return playable[Math.floor(Math.random() * playable.length)];
}
