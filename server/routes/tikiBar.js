import pool from '../db/mockDB.js';
import { readPetSave } from './petSave.js';
import { isTikiBarOwner, tikiBarOwnerId } from '../utils/tikiBarOwner.js';

// The Tiki Bar's drinks, for anybody to see (src/pages/TikiBar/page.tsx). They're the owner's saved
// list, kept where it always was (pet_saves, through /pet-save/tikibar); this gives out the drinks
// in it and nothing else: not whose they are, nor when they were changed, nor what was deleted.

const text = (value) => (typeof value === 'string' ? value : value == null ? '' : String(value));
const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

export function publicDrinks(save) {
    if (!Array.isArray(save?.drinks)) return null;
    return save.drinks.filter(isObject).map((drink) => ({
        id: text(drink.id),
        name: text(drink.name),
        glass: text(drink.glass),
        colour: text(drink.colour),
        ingredients: (Array.isArray(drink.ingredients) ? drink.ingredients : [])
            .filter(isObject)
            .map((each) => ({ amount: text(each.amount), item: text(each.item) })),
        method: text(drink.method),
        garnish: text(drink.garnish),
        notes: text(drink.notes),
        rating: Number(drink.rating) || 0,
        // (ice, garnishes and umbrella chosen by hand)
        ...(isObject(drink.dress) ? { dress: drink.dress } : {}),
    }));
}

export default async function tikiBarRoutes(fastify) {
    // `drinks` is null when none have been saved yet (or there's no owner set): the game shows its
    // starters. `owner`: whether that's who is asking (a login is optional: see authRoutes.js)
    fastify.get('/drinks', async (request, reply) => {
        try {
            const owner = tikiBarOwnerId();
            const save = owner ? await readPetSave(owner, 'tikibar', pool) : null;
            reply.header('Cache-Control', 'no-store');
            return { data: { drinks: publicDrinks(save), owner: isTikiBarOwner(request.user) } };
        } catch (error) {
            fastify.log.error(error);
            return reply.code(500).send({ error: 'Could not read the drinks' });
        }
    });
}
