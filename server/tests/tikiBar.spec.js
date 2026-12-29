import { jest } from '@jest/globals';
import Fastify from 'fastify';

const query = jest.fn();
jest.unstable_mockModule('../db/mockDB.js', () => ({ default: { query } }));
const { default: tikiBarRoutes, publicDrinks } = await import('../routes/tikiBar.js');
const { default: petSaveRoutes } = await import('../routes/petSave.js');
const { isTikiBarOwner } = await import('../utils/tikiBarOwner.js');
const { isOptionalAuthRoute, isPublicRoute } = await import('../utils/authRoutes.js');

const OWNER = '11111111-1111-4111-8111-1111111111aa';
const ALICE = '22222222-2222-4222-8222-222222222222';
const LIST = {
    version: 2, time: 1700000000000, deleted: { seed_zombie: 5 },
    drinks: [{ id: 'd1', name: 'Mai Tai', glass: 'rocks', colour: '#d8892f', ingredients: [{ amount: '2 oz', item: 'Rum', by: 'x' }], method: 'Shake.', garnish: 'Mint', notes: 'Good', rating: 5, edited: 1700000000000, dress: { ice: 'cubes', bits: [] }, user_id: OWNER }],
};

let saves;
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
    return fastify;
}
const as = (id, more = {}) => ({ headers: { ...(id ? { 'x-test-user': id } : {}), ...more } });
const put = (id, game, save, more) => ({ method: 'PUT', url: `/pet-save/${game}`, payload: { save }, ...as(id, more) });

beforeEach(() => {
    process.env.TIKI_BAR_OWNER_ID = OWNER.toUpperCase();
    saves = new Map([[`${OWNER}|tikibar`, LIST], [`${ALICE}|tikibar`, { time: 1, drinks: [{ id: 'a1', name: "Alice's" }] }]]);
    query.mockReset();
    query.mockImplementation(async (sql, [user, game, save, time]) => {
        const key = `${user}|${game}`;
        if (sql.trim().startsWith('SELECT')) return { rows: saves.has(key) ? [{ save: saves.get(key) }] : [] };
        saves.set(key, JSON.parse(save));
        return { rows: [{ saved_at: time }] };
    });
});
afterEach(async () => {
    delete process.env.TIKI_BAR_OWNER_ID;
    await Promise.all(apps.splice(0).map((each) => each.close()));
});

describe('the Tiki Bar', () => {
    test('anybody sees the owner\'s drinks, and nothing else about them', async () => {
        const fastify = await app();
        for (const who of [null, ALICE, OWNER]) {
            const response = await fastify.inject({ url: '/tiki-bar/drinks', ...as(who) });
            expect(response.statusCode).toBe(200);
            const { data } = response.json();
            expect(data.owner).toBe(who === OWNER);
            expect(data.drinks).toEqual([{ id: 'd1', name: 'Mai Tai', glass: 'rocks', colour: '#d8892f', ingredients: [{ amount: '2 oz', item: 'Rum' }], method: 'Shake.', garnish: 'Mint', notes: 'Good', rating: 5, dress: { ice: 'cubes', bits: [] } }]);
            expect(Object.keys(data).sort()).toEqual(['drinks', 'owner']);
            expect(response.body).not.toMatch(new RegExp(`${OWNER}|edited|deleted|1700000000000|@`, 'i'));
        }
    });

    test('only the owner\'s list can be written, and only by the owner', async () => {
        const fastify = await app();
        const before = JSON.stringify([...saves]);
        expect((await fastify.inject(put(null, 'tikibar', { time: 2, drinks: [] }))).statusCode).toBe(401);
        expect((await fastify.inject(put(ALICE, 'tikibar', { time: 2, drinks: [] }))).statusCode).toBe(403);
        expect((await fastify.inject(put(OWNER, 'tikibar', { time: 2, drinks: [] }, { 'x-agent': '1' }))).statusCode).toBe(403);
        expect(JSON.stringify([...saves])).toBe(before);
        const kept = await fastify.inject(put(OWNER, 'tikibar', { time: 2, drinks: [{ id: 'd2', name: 'New' }] }));
        expect(kept.json()).toEqual({ data: { status: 'kept' } });
        expect((await fastify.inject('/tiki-bar/drinks')).json().data.drinks.map((d) => d.name)).toEqual(['New']);
        // (hers is where it was, and still hers to read)
        expect((await fastify.inject({ url: '/pet-save/tikibar', ...as(ALICE) })).json().data.save.drinks[0].name).toBe("Alice's");
    });

    test('the other games\' saves are anybody\'s own, as ever', async () => {
        const fastify = await app();
        expect((await fastify.inject(put(ALICE, 'cryptlins', { time: 2, residents: [] }))).json()).toEqual({ data: { status: 'kept' } });
        expect((await fastify.inject(put(ALICE, 'chess', { time: 2 }))).statusCode).toBe(400);
    });

    test('with no owner set there are no drinks and nobody may write', async () => {
        const fastify = await app();
        for (const unset of [undefined, '', 'me', `${OWNER},${ALICE}`]) {
            if (unset === undefined) delete process.env.TIKI_BAR_OWNER_ID;
            else process.env.TIKI_BAR_OWNER_ID = unset;
            expect((await fastify.inject({ url: '/tiki-bar/drinks', ...as(OWNER) })).json()).toEqual({ data: { drinks: null, owner: false } });
            expect((await fastify.inject(put(OWNER, 'tikibar', { time: 2, drinks: [] }))).statusCode).toBe(403);
        }
        expect(isTikiBarOwner(null)).toBe(false);
        expect(isTikiBarOwner({ sub: undefined })).toBe(false);
    });

    test('a failed read says so, rather than that there are none', async () => {
        query.mockRejectedValue(new Error('down'));
        expect((await (await app()).inject('/tiki-bar/drinks')).statusCode).toBe(500);
    });

    test('only the exact address is open to guests', () => {
        expect(isOptionalAuthRoute('GET', '/tiki-bar/drinks')).toBe(true);
        expect(isOptionalAuthRoute('PUT', '/tiki-bar/drinks')).toBe(false);
        expect(isOptionalAuthRoute('GET', '/tiki-bar/drinks/x')).toBe(false);
        expect(isOptionalAuthRoute('GET', '/pet-save/tikibar')).toBe(false);
        expect(publicDrinks(null)).toBeNull();
    });
});
