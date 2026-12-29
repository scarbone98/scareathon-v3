// Which link previews there are. Messages, Discord and the like never run the site's code: they
// read a page's <head>. So the build writes a copy of index.html for each game and place, with its
// own title and picture (pages.ts), and the middleware serves that copy for its address.
// Used by both, so it imports nothing.

// Places in the station (?at=) with a preview of their own. No picture: the station's.
export const PLACES: Record<string, { title: string; picture?: string }> = {
  arcade: { title: 'Arcade' },
  tickets: { title: 'Ticket Counter', picture: 'tickets' },
  bench: { title: 'The Bench', picture: 'bench' },
  departures: { title: 'Scoreboard' },
  lockers: { title: 'Lockers' },
}

// In-site games' own addresses -> the game's name in the arcade
export const GAME_PATHS: Record<string, string> = {
  '/tiki-bar': 'Tiki Bar',
  '/casino': 'Monster House',
  '/crypt-clash': 'Crypt Clash',
  '/horde-rush': 'Horde Rush',
  '/wayside-fury': 'Wayside Fury',
  '/wayside-online': 'Wayside Online',
  '/mystery-crypt': 'Mystery Crypt',
  '/frog-ball': 'Frog Ball',
  '/ghost-ridge': 'Ghost Ridge',
  '/hippo-rapids': 'Hippo Rapids',
  '/muertos': 'Muertos',
  '/picto-box': 'Picto Box',
  '/scary-capitalist': 'Scary Capitalist',
  '/scaredle': 'Scaredle',
  '/cross-bones': 'Cross Bones',
}

// The same as normalizeMachineName in src/pages/Arcade/games.tsx, which reads ?open=
export const shareSlug = (name: string) =>
  name.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '')

// The built page for an address, or null for the ordinary one. A game that doesn't exist gives a
// page that doesn't either, and vercel.json's catch-all rewrite answers that with index.html.
export function sharePageFor(url: URL): string | null {
  const path = url.pathname.replace(/\/$/, '')
  if (Object.hasOwn(GAME_PATHS, path)) return `/share/game/${shareSlug(GAME_PATHS[path])}.html`
  if (path !== '/station') return null
  const at = url.searchParams.get('at') ?? ''
  const game = at === 'arcade' ? shareSlug(url.searchParams.get('open') ?? '') : ''
  if (game) return `/share/game/${game}.html`
  return Object.hasOwn(PLACES, at) ? `/share/place/${at}.html` : null
}
