// Waddle Waltz's arena (github.com/Sclondon/IcePond): a drop-in room where everyone skates the
// same frozen pond on the little planet together. No goal, no rounds, no score: free skating
// (the user asked for an online .io arena; a goal, if any, is theirs to name).
//
// Everyone who opens the game lands in the fullest room that has a seat (a new one opens when
// they're all full). Each game moves its own penguin and streams where it is; this server only
// keeps who's in each room and what they wear, and passes the states on to the rest.
//
// Empty places are filled by CPU penguins so a room never feels empty. One player's game (the
// room's "host", the one in longest) runs them all; if that player leaves, the next one does.
//
// Control messages are JSON text:
//   to the server:  join {name, look}   leave {}
//   from it:  welcome {you, ents}   ent {id, name, bot, look}   gone {id}   bots {ids}  (the CPU
//             penguins this game runs)   full {}
// A look is a short list of [piece, colour, colour] (small whole numbers the game understands).
// Penguin states are binary, relayed as sent: byte 0 is the packet kind, then STATE_BYTES a
// penguin, starting with its id; a game may only send states for penguins it runs.
// Rooms live in memory only.

import { cleanName } from '../eightBitEvilV2/rooms.js';

export const MAX_HUMANS = 12;
export const FILL_TO = 7; // CPU penguins make the room up to this many
export const K_STATE = 1;
export const STATE_BYTES = 26;
const MAX_ROOMS = 40;
const LIMITS = { packets: 40, bytes: 16_000, texts: 30 }; // per second, per socket
const OPEN = 1;
const BOT_NAMES = ['PIP', 'TUX', 'SKIPPER', 'WADDLES', 'FLURRY', 'PEBBLE', 'SLEET', 'MUMBLE', 'ROCKY', 'CHILL', 'BIRCH', 'FIGGY'];

// A look the game sent, or a plain one: up to 4 [piece 0-7, colour 0-15, colour 0-15]
export function cleanLook(look) {
    if (!Array.isArray(look)) return [];
    const ok = (n, max) => Number.isInteger(n) && n >= 0 && n <= max;
    return look
        .slice(0, 4)
        .filter((p) => Array.isArray(p) && p.length === 3 && ok(p[0], 7) && ok(p[1], 15) && ok(p[2], 15))
        .map((p) => [p[0], p[1], p[2]]);
}

export function createArenaManager({ log, now = () => Date.now(), random = Math.random } = {}) {
    const rooms = new Set();
    const seats = new Map(); // socket -> { room, id, window, packets, bytes, texts }

    const send = (socket, message) => {
        if (socket?.readyState === OPEN) socket.send(JSON.stringify(message));
    };
    const broadcast = (room, message, except = null) => {
        const text = JSON.stringify(message);
        for (const socket of room.sockets) if (socket !== except && socket.readyState === OPEN) socket.send(text);
    };
    const describe = (e) => ({ id: e.id, name: e.name, bot: e.bot, look: e.look });
    const humans = (room) => room.sockets.size;
    const bots = (room) => [...room.ents.values()].filter((e) => e.bot);

    // A CPU penguin's clothes: one to three pieces in random colours
    function botLook() {
        const look = [];
        if (random() < 0.65) look.push([0, Math.floor(random() * 9), Math.floor(random() * 9)]);
        const hat = random();
        if (hat < 0.3) look.push([1, Math.floor(random() * 9), Math.floor(random() * 9)]);
        else if (hat < 0.6) look.push([2, Math.floor(random() * 9), Math.floor(random() * 9)]);
        if (random() < (hat >= 0.6 ? 0.6 : 0.25) || look.length === 0) look.push([3, Math.floor(random() * 9), Math.floor(random() * 9)]);
        return look;
    }

    function addEnt(room, { name, bot, owner, look }) {
        let id = 1;
        while (room.ents.has(id)) id += 1;
        const ent = { id, name, bot, owner, look };
        room.ents.set(id, ent);
        return ent;
    }

    // CPU penguins fill the places players haven't; the host's game runs them all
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
            const bot = addEnt(room, { name, bot: true, owner: room.host, look: botLook() });
            broadcast(room, { t: 'ent', ...describe(bot) });
            have = bots(room);
        }
        for (const bot of have) bot.owner = room.host;
        if (room.sockets.has(room.host)) send(room.host, { t: 'bots', ids: have.map((e) => e.id) });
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
            room = { ents: new Map(), sockets: new Set(), host: null, botNames: Math.floor(random() * BOT_NAMES.length) };
            rooms.add(room);
        }
        const ent = addEnt(room, { name: cleanName(message.name, 'PENGUIN'), bot: false, owner: socket, look: cleanLook(message.look) });
        broadcast(room, { t: 'ent', ...describe(ent) });
        if (!room.host) room.host = socket;
        room.sockets.add(socket);
        seats.set(socket, { room, id: ent.id, window: now(), packets: 0, bytes: 0, texts: 0 });
        send(socket, { t: 'welcome', you: ent.id, ents: [...room.ents.values()].map(describe) });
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

    // The per-second allowance; bytes > 0 is a state packet, 0 a text message
    function allow(seat, bytes) {
        const t = now();
        if (t - seat.window >= 1000) {
            seat.window = t;
            seat.packets = 0;
            seat.bytes = 0;
            seat.texts = 0;
        }
        if (bytes === 0) {
            seat.texts += 1;
            return seat.texts <= LIMITS.texts;
        }
        seat.packets += 1;
        seat.bytes += bytes;
        return seat.packets <= LIMITS.packets && seat.bytes <= LIMITS.bytes;
    }

    function message(socket, m = {}) {
        if (m.t === 'join') {
            const seat = seats.get(socket);
            if (seat && !allow(seat, 0)) return;
            join(socket, m);
            return;
        }
        if (m.t === 'leave') leave(socket);
    }

    // A packet of penguin states. Returns false if it was dropped.
    function relay(socket, data) {
        const seat = seats.get(socket);
        if (!seat || data.length < 1 + STATE_BYTES || data[0] !== K_STATE || (data.length - 1) % STATE_BYTES !== 0) return false;
        if (!allow(seat, data.length)) return false;
        const { room } = seat;
        const buffer = Buffer.from(data);
        for (let at = 1; at < buffer.length; at += STATE_BYTES) {
            const ent = room.ents.get(buffer[at]);
            if (!ent || ent.owner !== socket) return false;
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

    log?.debug?.('Waddle Waltz arena ready');
    return { join, leave, disconnect: leave, message, relay, close, size: () => rooms.size, rooms: () => [...rooms] };
}
