import { BITE, FILL_TO, GAINS, K_STATE, SAFE_MS, START_SIZE, STATE_BYTES, createArenaManager } from '../wormrider/arena.js';
import { isPublicRoute } from '../utils/authRoutes.js';

function fakeSocket() {
    return {
        readyState: 1,
        texts: [],
        packets: [],
        send(data, options) {
            if (options?.binary) this.packets.push(Buffer.from(data));
            else this.texts.push(JSON.parse(data));
        },
        of(type) {
            return this.texts.filter((m) => m.t === type);
        },
        last(type) {
            return this.of(type).pop();
        },
    };
}

// One worm's state: where its head is
function state(id, x, z) {
    const out = Buffer.alloc(1 + STATE_BYTES);
    out[0] = K_STATE;
    out[1] = id;
    out.writeFloatLE(x, 3);
    out.writeFloatLE(0, 7);
    out.writeFloatLE(z, 11);
    return out;
}

describe('Wormrider arena', () => {
    let clock;
    let arena;
    const enter = (name) => {
        const socket = fakeSocket();
        arena.message(socket, { t: 'join', name, period: 768 });
        return socket;
    };
    beforeEach(() => {
        clock = 1_000_000;
        arena = createArenaManager({ now: () => clock, random: () => 0.3 });
    });

    test('the ws path is open to guests', () => {
        expect(isPublicRoute('GET', '/wormrider/ws')).toBe(true);
    });

    test('a room fills with AI worms run by the host, and hands them on when it leaves', () => {
        const a = enter('ANN');
        expect(a.last('welcome').you).toBe(1);
        expect(a.last('bots').ids).toHaveLength(FILL_TO - 1);
        const b = enter('BEN');
        expect(arena.rooms()[0].ents.size).toBe(FILL_TO);
        expect(b.of('bots')).toHaveLength(0);
        expect(a.last('bots').ids).toHaveLength(FILL_TO - 2);
        arena.leave(a);
        expect(b.last('bots').ids).toHaveLength(FILL_TO - 1);
    });

    test('states are relayed only for worms the game runs', () => {
        const a = enter('ANN');
        const b = enter('BEN');
        expect(arena.relay(a, state(1, 5, 5))).toBe(true);
        expect(b.packets).toHaveLength(1);
        expect(arena.relay(b, state(1, 5, 5))).toBe(false);
    });

    test('a bigger worm swallows a smaller one once; the smaller can never swallow back', () => {
        const a = enter('ANN');
        const b = enter('BEN');
        const B = b.last('welcome').you;
        clock += SAFE_MS + 1;
        const room = arena.rooms()[0];
        room.ents.get(1).size = START_SIZE * BITE + 0.1;
        arena.relay(a, state(1, 380, 0));
        arena.relay(b, state(B, -380, 0)); // 8 m apart round the repeat of the 768 m square
        arena.message(b, { t: 'claim', by: B, k: 'worm', v: 1 });
        expect(a.of('ate')).toHaveLength(0);
        arena.message(a, { t: 'claim', by: 1, k: 'worm', v: B });
        arena.message(a, { t: 'claim', by: 1, k: 'worm', v: B });
        expect(a.of('ate')).toHaveLength(1);
        expect(b.last('ate')).toMatchObject({ a: 1, k: 'worm', v: B });
        expect(b.last('ate').s).toBeGreaterThan(START_SIZE * BITE);
        // back after a moment, small again
        arena.message(b, { t: 'spawn', id: B });
        expect(b.of('alive')).toHaveLength(0);
        clock += 1_500;
        arena.message(b, { t: 'spawn', id: B });
        expect(a.last('alive')).toEqual({ t: 'alive', id: B, size: START_SIZE });
    });

    test('too far apart, or just come up: no swallow', () => {
        const a = enter('ANN');
        const b = enter('BEN');
        const B = b.last('welcome').you;
        arena.rooms()[0].ents.get(1).size = 8;
        arena.message(a, { t: 'claim', by: 1, k: 'worm', v: B });
        expect(a.of('ate')).toHaveLength(0); // still safe
        clock += SAFE_MS + 1;
        arena.relay(a, state(1, 0, 0));
        arena.relay(b, state(B, 0, 380)); // 380 m off: further than its 180 m body, a mouth and some lag
        arena.message(a, { t: 'claim', by: 1, k: 'worm', v: B });
        expect(a.of('ate')).toHaveLength(0);
    });

    test('a thing is eaten by the first claim only, and joiners hear it is gone', () => {
        const a = enter('ANN');
        const b = enter('BEN');
        const B = b.last('welcome').you;
        clock += SAFE_MS + 1;
        arena.message(b, { t: 'claim', by: B, k: 'harvester', v: 3 });
        arena.message(a, { t: 'claim', by: 1, k: 'harvester', v: 3 });
        expect(a.of('ate')).toEqual([{ t: 'ate', a: B, k: 'harvester', v: '3', s: Math.round(Math.sqrt(START_SIZE ** 2 + GAINS.harvester) * 1000) / 1000 }]);
        clock += 1000;
        const c = enter('CAL');
        expect(c.last('welcome').gone).toEqual([['harvester', '3', 24_000]]);
        clock += 25_000;
        arena.message(a, { t: 'claim', by: 1, k: 'person', v: '2.5' });
        arena.message(a, { t: 'claim', by: 1, k: 'harvester', v: 3 });
        expect(a.of('ate')).toHaveLength(3);
    });

    test('a kind the server does not list is not food: no growth, no news', () => {
        const a = enter('ANN');
        clock += SAFE_MS + 1;
        const before = a.texts.length;
        arena.message(a, { t: 'claim', by: 1, k: 'beacon', v: 1 });
        arena.message(a, { t: 'claim', by: 1, k: 'hasOwnProperty', v: 1 });
        expect(a.texts.length).toBe(before);
        expect(arena.rooms()[0].ents.get(1).size).toBe(START_SIZE);
    });
});
