import calendarSheet from '../db/google-sheets.js';
import { deleteCachePrefix, getOrRefreshCache } from '../utils/cacheManager.js';
import { enrichMovieData, findPosterUrl } from '../utils/tmdb.js';
import { EVENTS, eventFromQuery } from '../utils/scareathon.js';

const CALENDAR_TTL = 60 * 60 * 1000;
const CALENDAR_DAY_TTL = 30 * 60 * 1000;
const getCalendarYear = () => Number(new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', year: 'numeric'
}).format(new Date()));

// (browsers keep it a minute at most: the server's own copy is what lasts, and an admin
// can refresh that from the sheet)
function setReadCacheHeaders(reply, seconds) {
    reply.header('Cache-Control', `private, max-age=${Math.min(seconds, 60)}, stale-while-revalidate=60`);
}

// Forget the calendar (and each day's film details), so the next request reads the sheet
export function clearCalendarCache() {
    deleteCachePrefix('calendar_');
}

// An event's calendar is a tab of the sheet: Calendar-<year> (the Scareathon's October),
// Christmathon-<year> (December 1 to 25). Ask for one with ?event=.
export async function loadCalendarData(year = getCalendarYear(), event = EVENTS.scareathon) {
    return (await readCalendarTab(year, event)).data;
}

async function readCalendarTab(year, event) {
    const sheetTitle = `${event.sheetPrefix}-${year}`;
    const doc = await calendarSheet();
    const sheet = doc?.sheetsByTitle[sheetTitle];
    if (!sheet) {
        throw new Error(`Google spreadsheet is missing the ${sheetTitle} tab`);
    }

    const rows = await sheet.getRows();
    const data = Array(event.lastDay + 1).fill(null);
    for (const row of rows) {
        const day = Number(row.get('day'));
        const title = row.get('title')?.trim();
        if (!Number.isInteger(day) || day < 1 || day > event.lastDay || !title || data[day]) {
            throw new Error(`Invalid or duplicate day in ${sheetTitle}: ${row.get('day')}`);
        }
        data[day] = {
            day,
            title,
            lowResUrl: row.get('lowResUrl') || '',
            theme: row.get('theme') || '',
            releaseYear: row.get('releaseYear') || '',
            notes: row.get('notes') || ''
        };
    }
    if (data.slice(1).some(day => !day)) {
        throw new Error(`${sheetTitle} must contain one movie for every day from 1 to ${event.lastDay}`);
    }
    return { sheet, rows, data };
}

// Put an event's films on different nights. `films` is every film in its new order, each as
// { day, title }: the night it was on and its title, so an order made from an out-of-date
// calendar is turned down (409) rather than scrambling the sheet.
// Only the tab's day column is written, in one all-or-nothing request: the rest of a film's
// row stays with it. Watches are kept by night, so each moves with its film, in a
// transaction that only commits once the sheet is saved.
export async function reorderCalendar(db, films, event, year = getCalendarYear()) {
    const client = await db.connect();
    try {
        await client.query('BEGIN');
        // (one rearrangement at a time)
        await client.query("SELECT pg_advisory_xact_lock(hashtext('calendar_order'))");
        const { sheet, rows, data } = await readCalendarTab(year, event);

        const newDays = new Map(films.map((film, index) => [film.day, index + 1]));
        if (films.length !== event.lastDay || newDays.size !== event.lastDay
            || films.some(film => data[film.day]?.title !== film.title)) {
            const error = new Error('The calendar has changed since you opened it, so nothing was saved. Here it is now: make your changes again.');
            error.statusCode = 409;
            throw error;
        }

        const moved = [...newDays].filter(([from, to]) => from !== to).map(([from]) => from);
        if (moved.length > 0) {
            // Taken out, then put back: moved in place, two nights swapping would collide
            const { rows: watches } = await client.query(`
                DELETE FROM scareathon_watches
                WHERE season = $1 AND event = $2 AND day = ANY($3::int[])
                RETURNING user_id, day, created_at
            `, [year, event.id, moved]);
            if (watches.length > 0) {
                await client.query(`
                    INSERT INTO scareathon_watches (user_id, season, day, event, created_at)
                    SELECT w.user_id, $1::int, w.day, $2::text, w.created_at
                    FROM unnest($3::uuid[], $4::int[], $5::timestamptz[]) AS w (user_id, day, created_at)
                    ON CONFLICT DO NOTHING
                `, [year, event.id, watches.map(watch => watch.user_id),
                    watches.map(watch => newDays.get(Number(watch.day))), watches.map(watch => watch.created_at)]);
            }

            const column = sheet.headerValues.indexOf('day');
            const rowIndexes = rows.map(row => row.rowNumber - 1);
            await sheet.loadCells({
                startRowIndex: Math.min(...rowIndexes),
                endRowIndex: Math.max(...rowIndexes) + 1,
                startColumnIndex: column,
                endColumnIndex: column + 1,
            });
            for (const row of rows) {
                const from = Number(row.get('day'));
                const to = newDays.get(from);
                if (to !== from) sheet.getCell(row.rowNumber - 1, column).value = to;
            }
            await sheet.saveUpdatedCells();
        }
        await client.query('COMMIT');
        return { moved: moved.length };
    } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
    } finally {
        client.release();
        clearCalendarCache();
    }
}

// The calendar with every blank poster filled from TMDB (the Christmathon tab was made
// without posters), so the month's poster grid isn't empty tiles
export async function loadCalendarWithPosters(year = getCalendarYear(), event = EVENTS.scareathon) {
    const data = await loadCalendarData(year, event);
    await Promise.all(data.map(async (movie) => {
        if (movie && !movie.lowResUrl) movie.lowResUrl = await findPosterUrl(movie.title, movie.releaseYear);
    }));
    return data;
}

export default async function (fastify, options) {
    fastify.get('/calendar', async (request, reply) => {
        const event = eventFromQuery(request.query);
        if (!event) return reply.code(400).send({ error: 'Unknown event' });
        const year = getCalendarYear();
        const cacheKey = `calendar_${event.id}_${year}`;

        try {
            const data = await getOrRefreshCache(cacheKey, () => loadCalendarWithPosters(year, event), CALENDAR_TTL);
            setReadCacheHeaders(reply, CALENDAR_TTL / 1000);

            return { data: data };
        } catch (err) {
            console.log(err);
            reply.code(500).send({ error: 'An error has occurred with our database' });
        }
    });

    fastify.get('/calendar/:day', async (request, reply) => {
        const event = eventFromQuery(request.query);
        if (!event) return reply.code(400).send({ error: 'Unknown event' });
        try {
            const day = parseInt(request.params.day);
            const year = getCalendarYear();

            if (isNaN(day) || day < 1 || day > event.lastDay) {
                return reply.code(400).send({ error: `Day must be a number between 1 and ${event.lastDay}` });
            }

            // Check if specific day data is cached (with enrichment)
            const dayCacheKey = `calendar_${event.id}_${year}_day_enriched_${day}`;
            const enrichedMovie = await getOrRefreshCache(dayCacheKey, async () => {
                const calendarData = await getOrRefreshCache(`calendar_${event.id}_${year}`, () => loadCalendarWithPosters(year, event), CALENDAR_TTL);
                const dayMovie = calendarData[day];

                if (!dayMovie || !dayMovie.title) {
                    const error = new Error(`No movie found for day ${day}`);
                    error.statusCode = 404;
                    throw error;
                }

                try {
                    const tmdbData = await enrichMovieData(dayMovie.title, dayMovie.releaseYear);
                    return {
                        ...dayMovie,
                        ...tmdbData,
                        lowResUrl: dayMovie.lowResUrl || (tmdbData.posterPath
                            ? `https://image.tmdb.org/t/p/w342${tmdbData.posterPath}`
                            : '')
                    };
                } catch (error) {
                    console.error(`Failed to enrich "${dayMovie.title}":`, error);
                    return dayMovie;
                }
            }, CALENDAR_DAY_TTL);

            setReadCacheHeaders(reply, CALENDAR_DAY_TTL / 1000);

            return { data: enrichedMovie };
        } catch (err) {
            if (err.statusCode === 404) {
                return reply.code(404).send({ error: err.message });
            }

            console.log(err);
            reply.code(500).send({ error: 'An error has occurred with our database' });
        }
    });
}
