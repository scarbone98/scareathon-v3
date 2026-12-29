import { STARTERS } from './starters.js';

// How lists of drinks go together at the Tiki Bar. There is one bar, for everybody; any admin may
// change it, from any of their devices, two at once if they like. So a list that's sent in never
// replaces the bar's: they're joined drink by drink.
//
// A drink's `edited` is when it was last changed (ms), 0 for a starter nobody has touched. `deleted`
// has, by id, which edit of a drink was thrown away: that copy and any older one stay gone, whoever
// still has them, but one edited since, by somebody who hadn't heard, is kept. The game does the same
// sums (scripts/drink_book.gd, merge).

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);
const number = (value) => (Number.isFinite(Number(value)) ? Math.max(0, Math.floor(Number(value))) : 0);
const STARTER = new Map(STARTERS.map((drink) => [drink.id, drink]));

// A list as it's worked on here: { drinks, deleted }, or null if it isn't one
export function readList(list) {
    if (!isObject(list) || !Array.isArray(list.drinks)) return null;
    const drinks = new Map();
    for (const drink of list.drinks) {
        if (!isObject(drink) || typeof drink.id !== 'string' || !drink.id) continue;
        drinks.set(drink.id, { ...drink, edited: number(drink.edited) || (STARTER.has(drink.id) ? 0 : 1) });
    }
    const deleted = {};
    if (isObject(list.deleted)) for (const [id, edited] of Object.entries(list.deleted)) deleted[id] = number(edited);
    return { drinks: [...drinks.values()], deleted };
}

// The first versions of the game turned glasses they didn't know to rocks glasses, and dropped
// what they didn't know, without counting it as an edit: whether `held` is `ours` after that
const FIRST_GLASSES = ['tiki_mug', 'highball', 'rocks', 'coupe', 'hurricane', 'coconut'];
function wornDown(held, ours) {
    if (held.glass === 'rocks' && !FIRST_GLASSES.includes(ours.glass)) return true;
    return Object.keys(ours).some((key) => !(key in held)) && Object.keys(held).every((key) => key in ours);
}
const newer = (one, held) => one.edited > held.edited || (one.edited === held.edited && wornDown(held, one));

// Two copies of the same list, or the bar and one an admin has been changing. A starter nobody has
// touched, that only `ours` has, isn't added: it's been taken off, or the bar was never opened with it
export function merge(theirs, ours) {
    const deleted = { ...theirs.deleted };
    for (const [id, edited] of Object.entries(ours.deleted)) deleted[id] = Math.max(edited, deleted[id] ?? 0);
    const drinks = new Map(theirs.drinks.map((drink) => [drink.id, drink]));
    for (const drink of ours.drinks) {
        const held = drinks.get(drink.id);
        if (held ? newer(drink, held) : drink.edited > 0) drinks.set(drink.id, drink);
    }
    return settle([...drinks.values()], deleted);
}

function settle(drinks, deleted) {
    const left = drinks.filter((drink) => !(drink.id in deleted) || drink.edited > deleted[drink.id]);
    const gone = { ...deleted };
    for (const drink of left) delete gone[drink.id];
    return { drinks: left, deleted: gone };
}

const touched = (list) => list.drinks.some((drink) => drink.edited > 0) || Object.keys(list.deleted).length > 0;

const RECIPE = ['name', 'glass', 'colour', 'ingredients', 'method', 'garnish', 'notes'];
const recipe = (drink) => JSON.stringify(RECIPE.map((key) => (key === 'ingredients'
    ? (drink[key] ?? []).map((each) => [String(each?.amount ?? ''), String(each?.item ?? '')])
    : String(drink[key] ?? ''))));
const onlyStarred = (drink) => !drink.dress && recipe(drink) === recipe(STARTER.get(drink.id));

// An admin's own list, from before there was one bar, goes into it: { bar, joined }. `joined` is what's
// been learnt of whose drinks are whose: { first: key, seeds: { key: { starter id: its id on the bar } } }.
// Joining the same list again changes nothing, so it can always be sent.
//
// It only ever adds. A drink of their own has an id nobody else's has, so it's simply put on the bar (or, if
// it's there, the newer copy stands). The starters are the trouble, since everybody had the same six:
//  - one nobody has touched on the bar takes this admin's changes;
//  - one that somebody else has changed there, or taken off, is left alone, and this admin's stands
//    beside it as a drink of its own; unless all they'd done was star it, which isn't worth a second one;
//  - starters they'd taken off are taken off the bar only by the first list to join it (the bar's as good
//    as theirs then), and only if untouched. Nobody's list after that removes anything of anybody else's.
export function joinOld(bar, joined, key, list) {
    if (!touched(list)) return { bar, joined };
    const seeds = { ...(joined?.seeds?.[key] ?? {}) };
    const first = joined?.first ?? key;
    // (a list with nothing on it but gaps doesn't count as the first)
    const claims = joined?.first ?? (list.drinks.some((drink) => drink.edited > 0) ? key : undefined);
    const next = { ...(claims ? { first: claims } : {}), seeds: { ...(joined?.seeds ?? {}), [key]: seeds } };
    const fresh = !bar;
    const drinks = new Map((bar?.drinks ?? []).map((drink) => [drink.id, drink]));
    const deleted = { ...(bar?.deleted ?? {}) };

    for (const [id, edited] of Object.entries(list.deleted)) {
        const mine = STARTER.has(id) ? seeds[id] : id;
        if (mine) deleted[mine] = Math.max(edited, deleted[mine] ?? 0);
        else if (first === key && (drinks.get(id)?.edited ?? 0) === 0) deleted[id] = Math.max(edited, deleted[id] ?? 0);
    }
    for (const drink of list.drinks) {
        if (!STARTER.has(drink.id)) {
            const held = drinks.get(drink.id);
            if (!held || newer(drink, held)) drinks.set(drink.id, drink);
            continue;
        }
        if (drink.edited === 0) {
            if (fresh) drinks.set(drink.id, drink);
            continue;
        }
        let id = seeds[drink.id];
        if (!id) {
            const held = drinks.get(drink.id);
            const free = held ? held.edited === 0 : !(drink.id in deleted);
            if (!free) {
                if (onlyStarred(drink) || (held && recipe(held) === recipe(drink))) continue;
                let n = 2;
                while (drinks.has(`${drink.id}_${n}`) || `${drink.id}_${n}` in deleted) n += 1;
                id = `${drink.id}_${n}`;
            } else id = drink.id;
            seeds[drink.id] = id;
        }
        const held = drinks.get(id);
        if (!held || newer(drink, held)) drinks.set(id, { ...drink, id });
    }
    return { bar: settle([...drinks.values()], deleted), joined: next };
}

// An admin has changed the bar itself. Their own copy of a starter, on a device that hasn't been
// heard from yet, is an older copy of the one they've changed here
export function noteSeeds(bar, joined, key, list) {
    const seeds = { ...(joined?.seeds?.[key] ?? {}) };
    let more = false;
    for (const drink of list.drinks) {
        if (!STARTER.has(drink.id) || seeds[drink.id]) continue;
        const held = bar?.drinks.find((each) => each.id === drink.id);
        if (drink.edited > (held?.edited ?? 0)) {
            seeds[drink.id] = drink.id;
            more = true;
        }
    }
    return more ? { ...(joined ?? {}), seeds: { ...(joined?.seeds ?? {}), [key]: seeds } } : joined;
}

// What anybody may see: the drinks, and nothing of who changed them, or when, or what was taken off
const text = (value) => (typeof value === 'string' ? value : value == null ? '' : String(value));
export function publicDrinks(bar) {
    if (!Array.isArray(bar?.drinks)) return null;
    return bar.drinks.filter(isObject).map((drink) => ({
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
