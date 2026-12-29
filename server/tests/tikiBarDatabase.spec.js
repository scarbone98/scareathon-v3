import { jest } from '@jest/globals';
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';
import Fastify from 'fastify';

// The Tiki Bar's own SQL, for real: its table and the row that's worked on
const db = {};
jest.unstable_mockModule('../db/mockDB.js', () => ({ default: db }));
const { default: tikiBarRoutes } = await import('../routes/tikiBar.js');
const { PET_SAVE_SQL } = await import('../routes/petSave.js');
const ADMIN = '33333333-3333-4333-8333-333333333333';
let pg;
let app;
beforeAll(async () => {
    pg = new PGlite();
    await pg.exec('CREATE TABLE users (id uuid PRIMARY KEY, username text); CREATE TABLE user_pet_gifts (user_id uuid, gift_key text, PRIMARY KEY (user_id, gift_key)); CREATE ROLE authenticated; CREATE ROLE anon;');
    await pg.exec(PET_SAVE_SQL);
    const migration = await readFile(new URL('../db/migrations/20261230_tiki_bar.sql', import.meta.url), 'utf8');
    await pg.exec(migration);
    await pg.query('INSERT INTO users VALUES ($1, $2)', [ADMIN, 'Admin']);
    db.query = (sql, args) => pg.query(sql, args);
    db.connect = async () => ({ query: db.query, release() {} });
    process.env.ADMIN_USER_IDS = ADMIN;
    app = Fastify();
    app.decorateRequest('user', null);
    app.addHook('preValidation', async (request) => { request.user = { sub: ADMIN }; });
    await app.register(tikiBarRoutes, { prefix: '/tiki-bar' });
    await pg.exec(migration); // every start runs it again
});
afterAll(async () => { await app?.close(); await pg?.close(); delete process.env.ADMIN_USER_IDS; });

test('the bar is made, joined, changed and read, and the account\'s own list is left', async () => {
    const drinks = async () => (await app.inject('/tiki-bar/drinks')).json().data.drinks;
    expect(await drinks()).toBeNull();
    const old = { version: 2, time: 5, deleted: {}, drinks: [{ id: 'd1', name: 'Old "ñ" one', edited: 1700000000000 }] };
    await pg.query("INSERT INTO pet_saves (user_id, game, save, saved_at) VALUES ($1, 'tikibar', $2::jsonb, 5)", [ADMIN, JSON.stringify(old)]);
    const opened = await app.inject({ method: 'POST', url: '/tiki-bar/open', payload: {} });
    expect(opened.json().data.bar).toEqual({ drinks: old.drinks, deleted: {} });
    const list = { drinks: [{ id: 'd2', name: 'New', edited: 1700000000001 }], deleted: { d1: 1700000000000 } };
    expect((await app.inject({ method: 'PUT', url: '/tiki-bar/drinks', payload: { list } })).json().data.bar).toEqual(list);
    expect((await app.inject({ method: 'POST', url: '/tiki-bar/open', payload: {} })).json().data.bar).toEqual(list);
    expect((await drinks()).map((each) => each.name)).toEqual(['New']);
    expect((await pg.query('SELECT count(*)::int AS n FROM tiki_bar')).rows[0].n).toBe(1);
    expect((await pg.query("SELECT save FROM pet_saves WHERE game = 'tikibar'")).rows[0].save).toEqual(old);
});
