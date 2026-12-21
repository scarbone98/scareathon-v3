// Wormrider's arena (github.com/Sclondon/Wormrider): a drop-in desert shared by whoever is playing.
// No rounds: you come up small, eat and grow for as long as you last, and come up small again
// somewhere else when a bigger worm swallows you.
//
// Everyone who opens the game lands in the fullest room that has a seat. Each game moves its own
// worm and streams where its head is; one player's game (the room's "host", the one in longest)
// also runs the AI worms that fill the room up to FILL_TO, as Waddle Waltz does for its penguins.
//
// This server is the judge of everything players have to agree on (Gulp's rule: the first claim to
// arrive wins): every worm's size, who swallowed whom, and which shared things (harvesters, people,
// other prey, by slot) are eaten and for how long. A game claims a swallow; the server checks it and
// tells the whole room, and only then does any game play it. Sizes only ever come from here.
//
// Control messages are JSON text:
//   to the server:  join {name, period}   claim {by, k, v}   spawn {id}   leave {}
//     claim: worm `by` (this game's own worm or one of its AI worms) swallows k 'worm' v <worm id>,
//     or k <thing kind> v <slot key, e.g. "3" or "2.5">.  spawn: a swallowed worm comes back.
//     period: the side of the world's repeating square in metres (0: it doesn't repeat), for distances.
//   from it:  welcome {you, ents, clock, gone, start}   ent {id, name, bot, size, alive}   gone {id}
//             bots {ids} (the AI worms this game runs)   ate {a, k, v, s} (a: eater, s: its new size)
//             alive {id, size}   full {}
//     clock: the room's clock in ms (shared time for things that walk);  gone: [[k, v, ms left]].
// Worm states are binary, relayed as sent: byte 0 is K_STATE, then STATE_BYTES a worm: id u8,
// flags u8, x y z float32 (metres, the world's own place), heading uint16 (of a turn), gape u8,
// the sender's clock uint16 (ms). A game may only send states for worms it runs.
// Rooms live in memory only.

import { cleanName } from '../eightBitEvilV2/rooms.js';

export const MAX_HUMANS = 10;
export const FILL_TO = 9; // AI worms make the room up to this many
export const K_STATE = 1;
export const STATE_BYTES = 19;
export const START_SIZE = 3;
export const MAX_SIZE = 14;
export const BITE = 1.2; // to swallow a worm, the eater is at least this many times its size
export const WORM_GAIN = 0.5; // share of the prey's size squared that a swallowed worm adds
export const GAINS = { // size squared added by a thing (Wormrider's people.gd and prey.gd kinds); others PREY_GAIN
    harvester: 1.5, person: 0.12, skimmer: 0.15, delver: 0.3, skiff: 0.6, tripod: 1.0, crawler: 2.0, colossus: 6.0, beacon: 0.05,
};
export const PREY_GAIN = 0.12;
export const BACK_MS = { harvester: 25_000 }; // how long a thing stays eaten; others THING_BACK_MS
export const THING_BACK_MS = 40_000;
export const SAFE_MS = 3_000; // a worm just come up can't eat or be eaten
export const DEAD_MS = 1_000; // the least a swallowed worm stays gone
export const WORM_LENGTH = 60; // metres of body per unit of size
const MAX_ROOMS = 40;
const LIMITS = { packets: 30, bytes: 8_000, texts: 30, things: 8 }; // per second, per socket
const OPEN = 1;
const BOT_NAMES = ['DUNE', 'SIFT', 'RIPPLE', 'GRIT', 'MIRAGE', 'EMBER', 'HUSK', 'SIROC', 'QUILL', 'SHALE', 'OCHRE', 'TALUS'];

const round3 = (n) => Math.round(n * 1000) / 1000;

export function createArenaManager({ log, now = () => Date.now(), random = Math.random } = {}) {
    const rooms = new Set();
    const seats = new Map(); // socket -> { room, id, window, packets, bytes, texts, things }

    const send = (socket, message) => {
        if (socket?.readyState === OPEN) socket.send(JSON.stringify(message));
    };
    const broadcast = (room, message, except = null) => {
        const text = JSON.stringify(message);
        for (const socket of room.sockets) if (socket !== except && socket.readyState === OPEN) socket.send(text);
    };
    const describe = (e) => ({ id: e.id, name: e.name, bot: e.bot, size: e.size, alive: e.alive });
    const humans = (room) => room.sockets.size;
    const bots = (room) => [...room.ents.values()].filter((e) => e.bot);

    function addEnt(room, { name, bot, owner }) {
        let id = 1;
        while (room.ents.has(id)) id += 1;
        const ent = {
            id, name, bot, owner, size: START_SIZE, alive: true, safeUntil: now() + SAFE_MS, diedAt: 0,
            x: 0, y: 0, z: 0, placed: false,
        };
        room.ents.set(id, ent);
        return ent;
    }

    // AI worms fill the places players haven't; the host's game runs them all
    function balanceBots(room) {
        const want = humans(room) === 0 ? 0 : Math.max(0, FILL_TO - humans(room));
        let have = bots(room);
        while (have.length > want) {
            const out = have[have.length - 1];
            room.ents.delete(out.id);
            broadcast(room, { t: 'gone', id: out.id });
            have = bots(room);
        }
        while (have.length < want) {
            const taken = new Set(have.map((e) => e.name));
            let name = BOT_NAMES[room.botNames % BOT_NAMES.length];
            for (let i = 0; i < BOT_NAMES.length && taken.has(name); i += 1) {
                room.botNames += 1;
                name = BOT_NAMES[room.botNames % BOT_NAMES.length];
            }
            room.botNames += 1;
            const bot = addEnt(room, { name, bot: true, owner: room.host });
            broadcast(room, { t: 'ent', ...describe(bot) });
            have = bots(room);
        }
        for (const bot of have) bot.owner = room.host;
        if (room.sockets.has(room.host)) send(room.host, { t: 'bots', ids: have.map((e) => e.id) });
    }

    // Things eaten and not back yet, as [kind, slot, ms left]
    function goneThings(room) {
        const t = now();
        const out = [];
        for (const [key, until] of room.things) {
            if (until <= t) {
                room.things.delete(key);
                continue;
            }
            const at = key.indexOf(':');
            out.push([key.slice(0, at), key.slice(at + 1), until - t]);
        }
        return out;
    }

    function join(socket, message = {}) {
        if (seats.has(socket)) leave(socket);
        let room = null;
        for (const r of rooms) if (humans(r) < MAX_HUMANS && (!room || humans(r) > humans(room))) room = r;
        if (!room) {
            if (rooms.size >= MAX_ROOMS) {
                send(socket, { t: 'full' });
                return null;
            }
            const period = Number(message.period);
            room = {
                ents: new Map(), sockets: new Set(), host: null, things: new Map(), born: now(),
                period: Number.isFinite(period) && period > 0 && period < 1e6 ? period : 0,
                botNames: Math.floor(random() * BOT_NAMES.length),
            };
            rooms.add(room);
        }
        const ent = addEnt(room, { name: cleanName(message.name, 'WORM'), bot: false, owner: socket });
        broadcast(room, { t: 'ent', ...describe(ent) });
        if (!room.host) room.host = socket;
        room.sockets.add(socket);
        seats.set(socket, { room, id: ent.id, window: now(), packets: 0, bytes: 0, texts: 0, things: 0 });
        send(socket, {
            t: 'welcome', you: ent.id, ents: [...room.ents.values()].map(describe), clock: now() - room.born,
            gone: goneThings(room), start: START_SIZE,
        });
        balanceBots(room);
        return room;
    }

    function leave(socket) {
        const at = seats.get(socket);
        if (!at) return;
        seats.delete(socket);
        const { room, id } = at;
        room.sockets.delete(socket);
        room.ents.delete(id);
        if (room.sockets.size === 0) {
            rooms.delete(room);
            return;
        }
        broadcast(room, { t: 'gone', id });
        if (room.host === socket) room.host = room.sockets.values().next().value;
        balanceBots(room);
    }

    // The per-second allowance; kind: 'packet' (with bytes), 'text' or 'thing'
    function allow(seat, kind, bytes = 0) {
        const t = now();
        if (t - seat.window >= 1000) {
            seat.window = t;
            seat.packets = 0;
            seat.bytes = 0;
            seat.texts = 0;
            seat.things = 0;
        }
        if (kind === 'text') return ++seat.texts <= LIMITS.texts;
        if (kind === 'thing') return ++seat.things <= LIMITS.things;
        seat.packets += 1;
        seat.bytes += bytes;
        return seat.packets <= LIMITS.packets && seat.bytes <= LIMITS.bytes;
    }

    // Distance between two heads, the short way round if the world repeats
    function apart(room, a, b) {
        let dx = a.x - b.x;
        let dz = a.z - b.z;
        if (room.period > 0) {
            const p = room.period;
            dx -= p * Math.round(dx / p);
            dz -= p * Math.round(dz / p);
        }
        return Math.hypot(dx, a.y - b.y, dz);
    }

    const grown = (size, gain) => round3(Math.min(MAX_SIZE, Math.sqrt(size * size + gain)));

    function claim(socket, seat, m) {
        const { room } = seat;
        const eater = room.ents.get(Number(m.by));
        if (!eater || eater.owner !== socket || !eater.alive) return;
        const t = now();
        if (t < eater.safeUntil) return;
        if (m.k === 'worm') {
            const prey = room.ents.get(Number(m.v));
            if (!prey || prey === eater || !prey.alive || t < prey.safeUntil) return;
            if (eater.size < prey.size * BITE) return;
            // anywhere along the prey's body, with room for the eater's mouth and a little lag
            if (eater.placed && prey.placed && apart(room, eater, prey) > WORM_LENGTH * prey.size + 15 * eater.size + 40) return;
            prey.alive = false;
            prey.diedAt = t;
            eater.size = grown(eater.size, WORM_GAIN * prey.size * prey.size);
            broadcast(room, { t: 'ate', a: eater.id, k: 'worm', v: prey.id, s: eater.size });
            return;
        }
        const k = typeof m.k === 'string' && /^[a-z_]{1,16}$/.test(m.k) ? m.k : null;
        const v = typeof m.v === 'number' || typeof m.v === 'string' ? String(m.v) : '';
        if (!k || !/^[0-9.]{1,12}$/.test(v) || !allow(seat, 'thing')) return;
        const key = `${k}:${v}`;
        if ((room.things.get(key) ?? 0) > t) return;
        room.things.set(key, t + (BACK_MS[k] ?? THING_BACK_MS));
        eater.size = grown(eater.size, GAINS[k] ?? PREY_GAIN);
        broadcast(room, { t: 'ate', a: eater.id, k, v, s: eater.size });
    }

    function spawn(socket, seat, m) {
        const ent = seat.room.ents.get(Number(m.id));
        const t = now();
        if (!ent || ent.owner !== socket || ent.alive || t - ent.diedAt < DEAD_MS) return;
        ent.alive = true;
        ent.size = START_SIZE;
        ent.placed = false;
        ent.safeUntil = t + SAFE_MS;
        broadcast(seat.room, { t: 'alive', id: ent.id, size: ent.size });
    }

    function message(socket, m = {}) {
        const seat = seats.get(socket);
        if (seat && !allow(seat, 'text')) return;
        if (m.t === 'join') {
            join(socket, m);
            return;
        }
        if (!seat) return;
        if (m.t === 'claim') claim(socket, seat, m);
        else if (m.t === 'spawn') spawn(socket, seat, m);
        else if (m.t === 'leave') leave(socket);
    }

    // A packet of worm states. Returns false if it was dropped.
    function relay(socket, data) {
        const seat = seats.get(socket);
        if (!seat || data.length < 1 + STATE_BYTES || data[0] !== K_STATE || (data.length - 1) % STATE_BYTES !== 0) return false;
        if (!allow(seat, 'packet', data.length)) return false;
        const { room } = seat;
        const buffer = Buffer.from(data);
        for (let at = 1; at < buffer.length; at += STATE_BYTES) {
            const ent = room.ents.get(buffer[at]);
            if (!ent || ent.owner !== socket) return false;
        }
        for (let at = 1; at < buffer.length; at += STATE_BYTES) {
            const ent = room.ents.get(buffer[at]);
            const x = buffer.readFloatLE(at + 2);
            const y = buffer.readFloatLE(at + 6);
            const z = buffer.readFloatLE(at + 10);
            if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return false;
            ent.x = x;
            ent.y = y;
            ent.z = z;
            ent.placed = ent.alive;
        }
        for (const other of room.sockets) {
            if (other !== socket && other.readyState === OPEN) other.send(buffer, { binary: true });
        }
        return true;
    }

    function close() {
        rooms.clear();
        seats.clear();
    }

    log?.debug?.('Wormrider arena ready');
    return { join, leave, disconnect: leave, message, relay, close, size: () => rooms.size, rooms: () => [...rooms] };
}
