import { createHash } from 'node:crypto';
import pool from '../db/mockDB.js';
import { isAdminUser } from './inbox.js';
import { readPetSave } from './petSave.js';
import { joinOld, merge, noteSeeds, publicDrinks, readList } from '../tikiBar/bar.js';

// The Tiki Bar (src/pages/TikiBar/page.tsx): one bar, whose drinks anybody can see and the site's admins
// (ADMIN_USER_IDS / ADMIN_EMAILS) can change. How lists are joined is in tikiBar/bar.js.
//
// Before, everybody had a list of their own (/pet-save/tikibar, still there and still used by a game
// a browser has kept from then). An admin's goes into the bar when they open it; nobody else's does.

const MAX_LIST_BYTES = 256 * 1024;
const MAX_DRINKS = 500;

// Works on the bar with nobody else at it: `change` is given { bar, joined } and returns them as they
// should be, or null to leave them
async function withBar(change) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        await client.query('INSERT INTO public.tiki_bar (id) VALUES (1) ON CONFLICT (id) DO NOTHING');
        const { rows } = await client.query('SELECT bar, joined FROM public.tiki_bar WHERE id = 1 FOR UPDATE');
        const now = { bar: readList(rows[0]?.bar), joined: rows[0]?.joined ?? {} };
        const next = change(now);
        if (next && JSON.stringify([next.bar, next.joined]) !== JSON.stringify([now.bar, now.joined])) {
            const text = JSON.stringify(next.bar);
            if ((next.bar?.drinks.length ?? 0) > MAX_DRINKS || Buffer.byteLength(text) > MAX_LIST_BYTES) throw Object.assign(new Error('The bar is full'), { full: true });
            await client.query('UPDATE public.tiki_bar SET bar = $1::jsonb, joined = $2::jsonb, updated_at = now() WHERE id = 1', [text, JSON.stringify(next.joined ?? {})]);
        }
        await client.query('COMMIT');
        return (next ?? now).bar;
    } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
    } finally {
        client.release();
    }
}

// Whose list was whose, without keeping their id
const keyOf = (user) => createHash('sha256').update(`tiki-bar:${user.sub}`).digest('hex').slice(0, 16);

export default async function tikiBarRoutes(fastify) {
    // `drinks` is null until somebody has put one on the bar: the game shows its starters. `canEdit`:
    // whether whoever is asking may change them (a login is optional: see authRoutes.js)
    fastify.get('/drinks', async (request, reply) => {
        try {
            const { rows } = await pool.query('SELECT bar FROM public.tiki_bar WHERE id = 1');
            reply.header('Cache-Control', 'no-store');
            return { data: { drinks: publicDrinks(rows[0]?.bar), canEdit: isAdminUser(request.user) } };
        } catch (error) {
            fastify.log.error(error);
            return reply.code(500).send({ error: 'Could not read the drinks' });
        }
    });

    const forAdmins = async (request, reply) => {
        if (!isAdminUser(request.user)) return reply.code(403).send({ error: 'Admins only.' });
    };
    const answer = async (reply, change) => {
        try {
            const bar = await withBar(change);
            return { data: { bar } };
        } catch (error) {
            if (error.full) return reply.code(413).send({ error: error.message });
            fastify.log.error(error);
            return reply.code(500).send({ error: 'Could not open the bar' });
        }
    };

    // An admin opens the bar, to change it: the whole list as it's kept. The one they had of their own goes
    // into it: what their account holds and, sent as `list`, what only their device does
    fastify.post('/open', { bodyLimit: MAX_LIST_BYTES * 2, preHandler: forAdmins }, async (request, reply) => {
        const own = request.body?.list === undefined ? null : readList(request.body.list);
        if (request.body?.list !== undefined && !own) return reply.code(400).send({ error: 'Not a list of drinks' });
        let account;
        try {
            account = readList(await readPetSave(request.user.sub, 'tikibar', pool));
        } catch (error) {
            fastify.log.error(error);
            return reply.code(500).send({ error: 'Could not open the bar' });
        }
        return answer(reply, (state) => {
            const key = keyOf(request.user);
            for (const list of [account, own]) {
                if (list) state = joinOld(state.bar, state.joined, key, list);
            }
            return state;
        });
    });

    // An admin has changed something: their list, joined with whatever others have done meanwhile
    fastify.put('/drinks', { bodyLimit: MAX_LIST_BYTES * 2, preHandler: forAdmins }, async (request, reply) => {
        const list = readList(request.body?.list);
        if (!list) return reply.code(400).send({ error: 'Not a list of drinks' });
        return answer(reply, ({ bar, joined }) => ({
            bar: bar ? merge(bar, list) : list,
            joined: noteSeeds(bar, joined, keyOf(request.user), list),
        }));
    });
}
