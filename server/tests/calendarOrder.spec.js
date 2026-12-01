import { jest } from '@jest/globals';
import { PGlite } from '@electric-sql/pglite';
import { GoogleSpreadsheetWorksheet } from 'google-spreadsheet';

// Rearranging an event's films, against a real (in-memory) database and a made-up sheet
const calendarSheet = jest.fn();
jest.unstable_mockModule('../db/google-sheets.js', () => ({ default: calendarSheet }));
jest.unstable_mockModule('../utils/tmdb.js', () => ({ enrichMovieData: jest.fn(), findPosterUrl: jest.fn() }));

const { reorderCalendar } = await import('../routes/calendar.js');
const { EVENTS } = await import('../utils/scareathon.js');

const ALICE = '11111111-1111-4111-8111-111111111111';
const BOB = '22222222-2222-4222-8222-222222222222';
const event = EVENTS.christmathon;
let pg;
let db;
let cells;
let sheet;

// The order the panel sends: every night's film, with nights a and b swapped
function swapped(a, b) {
    const films = Array.from({ length: 25 }, (_, i) => ({ day: i + 1, title: `Movie ${i + 1}` }));
    [films[a - 1], films[b - 1]] = [films[b - 1], films[a - 1]];
    return films;
}

async function watches() {
    const { rows } = await pg.query('SELECT user_id, event, season, day FROM scareathon_watches ORDER BY user_id, event, season, day');
    return rows.map(row => `${row.user_id === ALICE ? 'alice' : 'bob'} ${row.event} ${row.season} ${row.day}`);
}

beforeAll(async () => {
    pg = new PGlite();
    await pg.exec(`
        CREATE TABLE scareathon_watches (
            user_id UUID NOT NULL, season INTEGER NOT NULL, day INTEGER NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(), event TEXT NOT NULL DEFAULT 'scareathon',
            PRIMARY KEY (user_id, event, season, day)
        )
    `);
    db = { connect: async () => ({ query: (sql, params) => pg.query(sql, params), release: () => {} }) };
});

afterAll(() => pg.close());

beforeEach(async () => {
    await pg.exec('DELETE FROM scareathon_watches');
    await pg.query(`
        INSERT INTO scareathon_watches (user_id, season, day, event) VALUES
            ($1, 2026, 3, 'christmathon'), ($1, 2026, 13, 'christmathon'), ($1, 2026, 3, 'scareathon'),
            ($2, 2026, 3, 'christmathon'), ($2, 2026, 5, 'christmathon'), ($2, 2025, 3, 'christmathon')
    `, [ALICE, BOB]);

    // The day column is the second one, and the rows start at row 2 (index 1)
    cells = new Map();
    const rows = Array.from({ length: 25 }, (_, i) => ({
        rowNumber: i + 2,
        get: key => ({ day: String(i + 1), title: `Movie ${i + 1}` })[key],
    }));
    sheet = {
        headerValues: ['title', 'day'],
        getRows: async () => rows,
        loadCells: jest.fn(async () => {}),
        getCell: (row, column) => {
            const key = `${row},${column}`;
            if (!cells.has(key)) cells.set(key, {});
            return cells.get(key);
        },
        saveUpdatedCells: jest.fn(async () => {}),
    };
    calendarSheet.mockResolvedValue({ sheetsByTitle: { 'Christmathon-2026': sheet } });
});

test('uses calls the real worksheet has', () => {
    for (const name of ['loadCells', 'getCell', 'saveUpdatedCells', 'getRows']) {
        expect(typeof GoogleSpreadsheetWorksheet.prototype[name]).toBe('function');
    }
});

test('swaps two nights in the day column, and each watch goes with its film', async () => {
    await expect(reorderCalendar(db, swapped(3, 13), event, 2026)).resolves.toEqual({ moved: 2 });

    expect(Object.fromEntries(cells)).toEqual({ '3,1': { value: 13 }, '13,1': { value: 3 } });
    expect(sheet.loadCells).toHaveBeenCalledWith({ startRowIndex: 1, endRowIndex: 26, startColumnIndex: 1, endColumnIndex: 2 });
    expect(sheet.saveUpdatedCells).toHaveBeenCalledTimes(1);
    // (Alice had seen both; October's and last year's are left alone)
    expect(await watches()).toEqual([
        'alice christmathon 2026 3', 'alice christmathon 2026 13', 'alice scareathon 2026 3',
        'bob christmathon 2025 3', 'bob christmathon 2026 5', 'bob christmathon 2026 13',
    ]);
});

test('turns down an order made from an old calendar, or one with a film twice', async () => {
    const before = await watches();
    const old = swapped(3, 13);
    old[0] = { day: 1, title: 'A film since replaced' };
    await expect(reorderCalendar(db, old, event, 2026)).rejects.toMatchObject({ statusCode: 409 });

    const twice = swapped(3, 13);
    twice[0] = twice[1];
    await expect(reorderCalendar(db, twice, event, 2026)).rejects.toMatchObject({ statusCode: 409 });

    expect(sheet.saveUpdatedCells).not.toHaveBeenCalled();
    expect(await watches()).toEqual(before);
});

test('leaves the watches as they were when the sheet cannot be saved', async () => {
    const before = await watches();
    sheet.saveUpdatedCells.mockRejectedValueOnce(new Error('Google is down'));
    await expect(reorderCalendar(db, swapped(3, 13), event, 2026)).rejects.toThrow('Google is down');
    expect(await watches()).toEqual(before);
});
