import { isWaysideFuryDevAuth } from '../wayside-fury/devAuth.js';

// Which requests skip or soften the Supabase JWT check in index.js.

// A Picto Box photo's picture, /picto-box/photos/<uuid>.jpg (loaded by <img>, so no token)
const PICTO_BOX_IMAGE = /^\/picto-box\/photos\/[0-9a-f-]{36}\.jpg(\?.*)?$/i;

// No token needed and none checked.
export function isPublicRoute(method, url) {
    const isLegacyEightBitEvilRoute =
        url.startsWith('/8bitevilreturns') &&
        !url.startsWith('/8bitevilreturns/runs') &&
        !url.startsWith('/8bitevilreturns/v2');

    // Keep legacy game data routes public, but require auth for score writes
    // and for V2's account save.
    return (
        isLegacyEightBitEvilRoute ||
        (method === 'GET' && ['/config/features', '/health', '/healthz'].includes(url.split('?')[0])) ||
        url.startsWith('/admin/strapi') ||
        (method === 'GET' && url.startsWith('/weekly-challenges/current')) ||
        (method === 'GET' && url.startsWith('/content-loop')) ||
        // The rune tablet's code is on show to everyone (redeeming it needs a login)
        (method === 'GET' && url.startsWith('/wayside/rune')) ||
        // Monster Bash spectating (the live socket and past results) is open to
        // guests; betting, chat and /me need a login.
        (method === 'GET' && (url.startsWith('/monster-bash/ws') || url.startsWith('/monster-bash/recent'))) ||
        // The capsule machine's price and odds are on its glass for all to see (a turn needs a login)
        (method === 'GET' && url.startsWith('/capsule/machine')) ||
        // Anyone can watch the casino's races; betting needs a login.
        (method === 'GET' && url.startsWith('/casino/racing/ws')) ||
        // Crypt Clash friend matches are open to guests.
        (method === 'GET' && url.startsWith('/crypt-clash/ws')) ||
        // So are Frog Ball co-op rooms.
        (method === 'GET' && url.startsWith('/frog-ball/ws')) ||
        // And Hippo Rapids rafts (solo needs no server at all).
        (method === 'GET' && url.startsWith('/hippo-rapids/ws')) ||
        // Fury's transport authenticates with a one-use ticket issued after JWT
        // verification. Unauthenticated sockets cannot create/join/relay.
        (method === 'GET' && url.split('?')[0] === '/wayside-fury/coop/ws') ||
        (method === 'POST' && url === '/wayside-fury/coop/dev-ticket' && isWaysideFuryDevAuth()) ||
        // Anyone can watch the Wayside Online lounge and see who's about (coming in needs a login)
        (method === 'GET' && (url.startsWith('/wayside-online/lounge/ws') || url.startsWith('/wayside-online/lounge/crowd'))) ||
        // 8 Bit Evil Returns V2 co-op rooms are open to guests.
        (method === 'GET' && (url.startsWith('/8bitevilreturns/v2/ws') || url.startsWith('/8bitevilreturns/v2/rooms'))) ||
        // So are October Valley's.
        (method === 'GET' && url.startsWith('/october-valley/ws')) ||
        // And The Clearing's maze rooms.
        (method === 'GET' && url.startsWith('/the-clearing/ws')) ||
        (method === 'GET' && url.startsWith('/close-encounters/ws')) ||
        (method === 'GET' && url.startsWith('/close-encounters/arena/ws')) ||
        // And Liquid Metal's arena.
        (method === 'GET' && url.startsWith('/liquid-metal/ws')) ||
        // And Gulp's shared sea.
        (method === 'GET' && url.startsWith('/gulp/ws')) ||
        // And Penguin Slide's race rooms.
        (method === 'GET' && url.startsWith('/penguins/ws')) ||
        // And Waddle Waltz's shared pond.
        (method === 'GET' && url.startsWith('/waddle-waltz/ws')) ||
        // And Wormrider's shared desert.
        (method === 'GET' && url.startsWith('/wormrider/ws')) ||
        (method === 'GET' && PICTO_BOX_IMAGE.test(url)) ||
        method === 'OPTIONS'
    );
}

// Guests may read these; a token, when sent, is still verified so the
// signed-in player's own entry can be highlighted.
export function isOptionalAuthRoute(method, url) {
    return method === 'GET' && (
        url.startsWith('/games/getLeaderboard') ||
        // A player's best in each game (their profile card on the station's scoreboard)
        url.startsWith('/games/playerBests') ||
        // The Picto Box wall: anyone can look; signed in, you can take your own down
        url === '/picto-box/photos' || url.startsWith('/picto-box/photos?') ||
        // Wayside Online: anyone can read the boards; signed in, you see your own reactions
        url.startsWith('/wayside-online/threads') ||
        // The radio's other frequency: anyone can hear everyone's One Man Band tunes
        url.startsWith('/band-songs/air') ||
        // The Tiki Bar's drinks: anyone can see them; signed in, an admin is told they may change them
        url.split('?')[0] === '/tiki-bar/drinks' ||
        // How players look (the lounge draws everyone in it, for guests too)
        url.startsWith('/user/looks')
    );
}
