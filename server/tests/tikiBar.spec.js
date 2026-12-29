import { jest } from '@jest/globals';
import Fastify from 'fastify';

// The routes over a stand-in for the two tables; one at a time may hold the bar's row, as in the real one
let bar;
let saves;
let held;
let waiting;
const run = async (sql, params = []) => {
    const text = sql.replace(/\s+/g, ' ').trim();
    if (text.startsWith('SELECT save FROM public.pet_saves')) return { rows: saves.has(params.join('|')) ? [{ save: saves.get(params.join('|')) }] : [] };
    if (text.startsWith('INSERT INTO public.pet_saves')) {
        saves.set(`${params[0]}|${params[1]}`, JSON.parse(params[2]));
        return { rows: [{ saved_at: params[3] }] };
    }
    if (text.startsWith('INSERT INTO public.tiki_bar')) { bar ??= { bar: null, joined: {} }; return { rows: [] }; }
    if (text.startsWith('SELECT bar')) return { rows: bar ? [structuredClone(bar)] : [] };
    if (text.startsWith('UPDATE public.tiki_bar')) { bar = { bar: JSON.parse(params[0]), joined: JSON.parse(params[1]) }; return { rows: [] }; }
    if (['BEGIN', 'COMMIT', 'ROLLBACK'].includes(text)) return { rows: [] };
    throw new Error(`unexpected statement: ${text}`);
};
const connect = async () => {
    const client = {
        query: async (sql, params) => {
            if (sql.includes('FOR UPDATE')) {
                if (held) await new Promise((go) => waiting.push(go));
                held = true;
            }
            await new Promise((go) => setTimeout(go, 1));
            const result = await run(sql, params);
            if (held && ['COMMIT', 'ROLLBACK'].includes(sql)) { held = false; waiting.shift()?.(); }
            return result;
        },
        release: () => {},
    };
    return client;
};
const query = jest.fn();
jest.unstable_mockModule('../db/mockDB.js', () => ({ default: { query, connect } }));
const { default: tikiBarRoutes } = await import('../routes/tikiBar.js');
const { default: petSaveRoutes } = await import('../routes/petSave.js');
const { STARTERS } = await import('../tikiBar/starters.js');
const { isOptionalAuthRoute, isPublicRoute } = await import('../utils/authRoutes.js');

const STEW = '11111111-1111-4111-8111-1111111111aa';
const SAM = '33333333-3333-4333-8333-3333333333bb';
const ALICE = '22222222-2222-4222-8222-222222222222';
const apps = [];
async function app() {
    const fastify = Fastify();
    fastify.decorateRequest('user', null);
    // Stands in for the JWT check: x-test-user is the signed-in player
    fastify.addHook('preValidation', async (request, reply) => {
        const id = request.headers['x-test-user'];
        request.user = id ? { sub: id, email: `${id}@example.com`, agent: request.headers['x-agent'] ? true : undefined } : null;
        if (!id && !isPublicRoute(request.method, request.url) && !isOptionalAuthRoute(request.method, request.url)) return reply.code(401).send({});
    });
    fastify.register(tikiBarRoutes, { prefix: '/tiki-bar' });
    fastify.register(petSaveRoutes, { prefix: '/pet-save' });
    await fastify.ready();
    apps.push(fastify);
    const go = (method, url, who, payload, more = {}) => fastify.inject({ method, url, payload, headers: { ...(who ? { 'x-test-user': who } : {}), ...more } });
    return {
        go,
        see: async (who) => (await go('GET', '/tiki-bar/drinks', who)).json().data,
        open: async (who, list) => (await go('POST', '/tiki-bar/open', who, list ? { list } : {})).json().data.bar,
        put: async (who, list) => (await go('PUT', '/tiki-bar/drinks', who, { list })).json().data.bar,
    };
}

const drink = (id, name, edited, more = {}) => ({ id, name, glass: 'rocks', colour: '#d8892f', ingredients: [], method: '', garnish: '', notes: '', rating: 0, edited, ...more });
const starters = (changes = {}, gone = []) => ({
    version: 2, time: 5, deleted: Object.fromEntries(gone.map((id) => [id, 0])),
    drinks: STARTERS.filter(({ id }) => !gone.includes(id)).map((each) => ({ ...each, rating: 0, edited: 0, ...(changes[each.id] ?? {}) })),
});
const withMore = (list, ...more) => ({ ...list, drinks: [...list.drinks, ...more] });
const names = (list) => list.drinks.map((each) => each.name);
const of = (list, id) => list.drinks.find((each) => each.id === id);

// What Stewart has from before: Mai Tai with notes, Painkiller starred, Zombie taken off, two of his own
const OLD = withMore(starters({ seed_mai_tai: { notes: 'his', edited: 100 }, seed_painkiller: { rating: 5, edited: 110 } }, ['seed_zombie']), drink('d1', 'House Punch', 120, { rating: 4 }));
const DEVICE = withMore(OLD, drink('d2', 'Only on his phone', 130));

beforeEach(() => {
    process.env.ADMIN_USER_IDS = `${STEW},${SAM}`;
    bar = undefined;
    held = false;
    waiting = [];
    saves = new Map();
    query.mockReset();
    query.mockImplementation(run);
});
afterEach(async () => {
    delete process.env.ADMIN_USER_IDS;
    await Promise.all(apps.splice(0).map((each) => each.close()));
});

describe('who may do what', () => {
    test('anybody sees the drinks, and nothing else about them', async () => {
        const { go, see, open } = await app();
        expect(await see()).toEqual({ drinks: null, canEdit: false });
        await open(STEW, { drinks: [{ ...drink('d1', 'Mai Tai', 1700000000000, { dress: { ice: 'cubes', bits: [] }, rating: 5 }), user_id: STEW }], deleted: { seed_zombie: 77777 } });
        for (const who of [null, ALICE, STEW, SAM]) {
            const response = await go('GET', '/tiki-bar/drinks', who);
            expect(response.json().data).toEqual({
                canEdit: who === STEW || who === SAM,
                drinks: [{ id: 'd1', name: 'Mai Tai', glass: 'rocks', colour: '#d8892f', ingredients: [], method: '', garnish: '', notes: '', rating: 5, dress: { ice: 'cubes', bits: [] } }],
            });
            expect(response.body).not.toMatch(/edited|deleted|joined|7777|1700000000000|1111-|@/);
        }
    });

    test('only admins change it, and never an agent key', async () => {
        const { go, put } = await app();
        await put(SAM, { drinks: [drink('d1', 'One', 5)], deleted: {} });
        const before = JSON.stringify(bar);
        const list = { drinks: [], deleted: { d1: 9 } };
        for (const [method, url] of [['PUT', '/tiki-bar/drinks'], ['POST', '/tiki-bar/open']]) {
            expect((await go(method, url, null, { list })).statusCode).toBe(401);
            expect((await go(method, url, ALICE, { list })).statusCode).toBe(403);
            expect((await go(method, url, STEW, { list }, { 'x-agent': '1' })).statusCode).toBe(403);
            expect((await go(method, url, STEW, { list: 'x' })).statusCode).toBe(400);
        }
        expect(JSON.stringify(bar)).toBe(before);
    });

    test('everybody\'s own list from before goes on being theirs', async () => {
        const { go, open } = await app();
        for (const who of [ALICE, STEW]) expect((await go('PUT', '/pet-save/tikibar', who, { save: OLD })).json()).toEqual({ data: { status: 'kept' } });
        const kept = JSON.stringify([...saves]);
        await open(STEW, DEVICE);
        expect(JSON.stringify([...saves])).toBe(kept);
        expect((await go('GET', '/pet-save/tikibar', ALICE)).json().data.save).toEqual(OLD);
    });

    test('when it can\'t be read it says so, and a full bar is refused', async () => {
        const { go, put } = await app();
        await put(STEW, { drinks: [drink('d1', 'One', 5)], deleted: {} });
        const before = JSON.stringify(bar);
        expect((await go('PUT', '/tiki-bar/drinks', STEW, { list: { drinks: Array.from({ length: 501 }, (_, i) => drink(`x${i}`, 'x', 9)) } })).statusCode).toBe(413);
        expect(JSON.stringify(bar)).toBe(before);
        query.mockRejectedValue(new Error('down'));
        expect((await go('GET', '/tiki-bar/drinks')).statusCode).toBe(500);
        expect((await go('POST', '/tiki-bar/open', STEW, {})).statusCode).toBe(500);
    });

    test('only that address is open to guests', () => {
        expect(isOptionalAuthRoute('GET', '/tiki-bar/drinks')).toBe(true);
        expect(isOptionalAuthRoute('PUT', '/tiki-bar/drinks')).toBe(false);
        expect(isOptionalAuthRoute('POST', '/tiki-bar/open')).toBe(false);
    });
});

describe('an admin\'s own list from before', () => {
    const HIS = ['Mai Tai', 'Painkiller', 'Jungle Bird', 'Navy Grog', 'Daiquiri', 'House Punch', 'Only on his phone'];

    test('joins whole: the account\'s, and what only the device has', async () => {
        const { open } = await app();
        saves.set(`${STEW}|tikibar`, OLD);
        await open(STEW);
        const list = await open(STEW, DEVICE);
        expect(names(list)).toEqual(HIS);
        expect(of(list, 'seed_mai_tai').notes).toBe('his');
        expect(of(list, 'seed_painkiller').rating).toBe(5);
    });

    test('and only once: what has been taken off or changed since stays so', async () => {
        const { open, put } = await app();
        saves.set(`${STEW}|tikibar`, OLD);
        let list = await open(STEW, DEVICE);
        const without = (id) => { list.deleted[id] = of(list, id).edited; list.drinks = list.drinks.filter((each) => each.id !== id); };
        without('d1'); without('seed_mai_tai'); without('seed_daiquiri');
        of(list, 'd2').name = 'Renamed';
        of(list, 'd2').edited = 500;
        await put(SAM, list);
        list = await open(STEW, DEVICE);
        expect(names(list)).toEqual(['Painkiller', 'Jungle Bird', 'Navy Grog', 'Renamed']);
    });

    test('a second device, never heard from: what is newer on it wins, its older copies don\'t come twice', async () => {
        const { open, put } = await app();
        let list = await open(STEW, OLD);
        of(list, 'seed_navy_grog').notes = 'changed on the bar';
        of(list, 'seed_navy_grog').edited = 600;
        await put(STEW, list);
        list = await open(STEW, withMore(starters({ seed_mai_tai: { notes: 'older', edited: 90 }, seed_navy_grog: { notes: 'older', edited: 95 }, seed_painkiller: { notes: 'newer', edited: 200 } }), drink('d3', 'Tablet', 140)));
        expect(names(list)).toEqual(['Mai Tai', 'Painkiller', 'Jungle Bird', 'Navy Grog', 'Daiquiri', 'House Punch', 'Tablet']);
        expect([of(list, 'seed_mai_tai').notes, of(list, 'seed_navy_grog').notes, of(list, 'seed_painkiller').notes]).toEqual(['his', 'changed on the bar', 'newer']);
    });

    test('another admin with only the starters changes nothing, before or after', async () => {
        const { open, see } = await app();
        saves.set(`${SAM}|tikibar`, starters());
        expect(await open(SAM, starters())).toBeNull();
        expect((await see()).drinks).toBeNull();
        const list = await open(STEW, DEVICE);
        expect(names(list)).toEqual(HIS);
        expect(await open(SAM, starters())).toEqual(list);
        expect(await open(SAM, starters({}, ['seed_daiquiri', 'seed_jungle_bird']))).toEqual(list);
    });

    // Sam's: Mai Tai with a recipe of his, Painkiller and Zombie only starred, Daiquiri taken off, one of his own
    const SAMS = withMore(starters({ seed_mai_tai: { notes: 'Sam\'s', edited: 900 }, seed_painkiller: { rating: 1, edited: 910 }, seed_zombie: { rating: 2, edited: 920 } }, ['seed_daiquiri']), drink('s1', 'Sam\'s Own', 930));

    test('another admin with an old list, after: only adds', async () => {
        const { open } = await app();
        const his = await open(STEW, DEVICE);
        const list = await open(SAM, SAMS);
        expect(names(list)).toEqual([...HIS, 'Mai Tai', 'Sam\'s Own']);
        for (const each of his.drinks) expect(of(list, each.id)).toEqual(each);
        expect(of(list, 'seed_mai_tai_2').notes).toBe('Sam\'s');
        // (and again changes nothing, nor when his has been taken off)
        expect(await open(SAM, SAMS)).toEqual(list);
        expect(await open(STEW, DEVICE)).toEqual(list);
    });

    test('what of another admin\'s has been taken off stays off', async () => {
        const { open, put } = await app();
        await open(STEW, DEVICE);
        const list = await open(SAM, SAMS);
        for (const id of ['seed_mai_tai_2', 's1']) { list.deleted[id] = of(list, id).edited; list.drinks = list.drinks.filter((each) => each.id !== id); }
        await put(STEW, list);
        expect(names(await open(SAM, SAMS))).toEqual(HIS);
    });

    test('another admin with an old list, before: Stewart\'s still all gets in', async () => {
        const { open } = await app();
        const sams = await open(SAM, SAMS);
        const list = await open(STEW, DEVICE);
        for (const each of sams.drinks.filter(({ edited }) => edited)) expect(of(list, each.id)).toEqual(each);
        expect(names(list).filter((name) => ['House Punch', 'Only on his phone'].includes(name))).toHaveLength(2);
        expect(list.drinks.filter(({ name }) => name === 'Mai Tai').map(({ notes }) => notes)).toEqual(['Sam\'s', 'his']);
        expect(await open(STEW, DEVICE)).toEqual(list);
    });

    test('another admin puts one on a bar of starters before he comes: his deletions still count', async () => {
        const { open, put } = await app();
        await put(SAM, withMore(starters(), drink('s2', 'New', 50)));
        const list = await open(STEW, DEVICE);
        expect(names(list).sort()).toEqual([...HIS, 'New'].sort());
        expect(of(list, 'seed_mai_tai').notes).toBe('his');
    });
});

describe('two admins at once', () => {
    test('neither loses the other\'s drinks', async () => {
        const { open, put, see } = await app();
        const start = await open(STEW, DEVICE);
        await Promise.all([
            put(STEW, withMore(start, drink('n1', 'From Stewart', 1000))),
            put(SAM, withMore(start, drink('n2', 'From Sam', 1001))),
            put(SAM, { drinks: start.drinks.filter(({ id }) => id !== 'd1'), deleted: { ...start.deleted, d1: 120 } }),
            put(STEW, { ...start, drinks: start.drinks.map((each) => (each.id === 'd2' ? { ...each, rating: 3, edited: 1002 } : each)) }),
        ]);
        const { drinks } = await see();
        expect(drinks.map(({ name }) => name)).toEqual(expect.arrayContaining(['From Stewart', 'From Sam', 'Only on his phone']));
        expect(drinks.some(({ id }) => id === 'd1')).toBe(false);
        expect(of({ drinks }, 'd2').rating).toBe(3);
    });

    test('on one drink the newer change stands, and a change made without hearing of a deletion is kept', async () => {
        const { open, put } = await app();
        const start = await open(STEW, DEVICE);
        await put(SAM, { ...start, drinks: start.drinks.map((each) => (each.id === 'd1' ? { ...each, notes: 'later', edited: 2000 } : each)) });
        let list = await put(STEW, { ...start, drinks: start.drinks.map((each) => (each.id === 'd1' ? { ...each, notes: 'earlier', edited: 1999 } : each)) });
        expect(of(list, 'd1').notes).toBe('later');
        list = await put(STEW, { drinks: [], deleted: { d1: 1999 } });
        expect(of(list, 'd1').notes).toBe('later');
        list = await put(STEW, { drinks: [], deleted: { d1: 2000 } });
        expect(of(list, 'd1')).toBeUndefined();
    });
});
