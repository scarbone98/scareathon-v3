// Build step: a copy of index.html per game and place, with its own link preview (see links.ts)
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import type { Plugin } from 'vite'
import { GAME_PATHS, PLACES, shareSlug } from './links.ts'

const SITE = 'https://www.waysidestation.com'
const root = fileURLToPath(new URL('../', import.meta.url))

type Card = { file: string; title: string; description?: string; url: string; picture: string }

// The arcade's list is TSX full of React and browser code, so it's read, not run
function readGames() {
  const file = join(root, 'src/pages/Arcade/games.tsx')
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const constants = new Map<string, string>()
  const games: { name: string; tagline: string; film: string }[] = []
  const field = (object: ts.ObjectLiteralExpression, key: string) =>
    object.properties.find((p): p is ts.PropertyAssignment => ts.isPropertyAssignment(p) && p.name.getText() === key)?.initializer
  const text = (node?: ts.Expression) =>
    !node ? '' : ts.isStringLiteralLike(node) ? node.text : ts.isIdentifier(node) ? constants.get(node.text) ?? '' : ''
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && ts.isStringLiteralLike(node.initializer))
      constants.set(node.name.text, node.initializer.text)
    if (ts.isObjectLiteralExpression(node)) {
      const cartridge = field(node, 'cartridge')
      const name = text(field(node, 'name'))
      const film = field(node, 'videoUrl')?.getText().match(/([A-Za-z0-9_]+)\.mp4/)?.[1]
      if (name && film && cartridge && ts.isObjectLiteralExpression(cartridge))
        games.push({ name, film, tagline: text(field(cartridge, 'tagline')) })
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return games
}

function cards(): Card[] {
  const games = readGames().filter((game) => shareSlug(game.name)) // (not "???")
  for (const name of Object.values(GAME_PATHS))
    if (!games.some((game) => game.name === name)) throw new Error(`share/links.ts: no game called "${name}" in games.tsx`)
  return [
    ...games.map(({ name, tagline, film }) => {
      const card = `/share/games/${film}.jpg`
      return {
        file: `game/${shareSlug(name)}`,
        title: name,
        description: tagline,
        url: `/station?at=arcade&open=${encodeURIComponent(name)}`,
        picture: existsSync(join(root, 'public', card)) ? card : `/game-recordings/stills/${film}.jpg`,
      }
    }),
    ...Object.entries(PLACES).map(([at, { title, picture = 'station' }]) => ({
      file: `place/${at}`, title, url: `/station?at=${at}`, picture: `/share/${picture}.jpg`,
    })),
  ]
}

const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

function withCard(html: string, card: Card) {
  const set = (key: string, value: string) => {
    const tag = new RegExp(`(<meta (?:property|name)="${key}" content=")[^"]*"`)
    if (!tag.test(html)) throw new Error(`index.html has no ${key}`)
    html = html.replace(tag, (_, start: string) => `${start}${escape(value)}"`)
  }
  // Apps keep a picture for as long as its address stays the same, so a new one gets a new address
  const version = createHash('sha256').update(readFileSync(join(root, 'public', card.picture))).digest('hex').slice(0, 8)
  const image = `${SITE}${card.picture}?v=${version}`
  for (const key of ['og:title', 'twitter:title', 'og:image:alt']) set(key, card.title)
  for (const key of ['og:image', 'twitter:image']) set(key, image)
  if (card.description) for (const key of ['og:description', 'twitter:description']) set(key, card.description)
  set('og:url', `${SITE}${card.url}`)
  // Only the made cards are this size; for a still, leave it to the app to measure
  if (card.picture.startsWith('/game-recordings/')) html = html.replace(/\s*<meta property="og:image:(width|height)"[^>]*>/g, '')
  return html
}

export function sharePages(): Plugin {
  let out = ''
  return {
    name: 'share-pages',
    apply: 'build',
    configResolved(config) { out = join(config.root, config.build.outDir) },
    closeBundle() {
      const html = readFileSync(join(out, 'index.html'), 'utf8')
      const all = cards()
      for (const card of all) {
        const file = join(out, 'share', `${card.file}.html`)
        mkdirSync(dirname(file), { recursive: true })
        writeFileSync(file, withCard(html, card))
      }
      console.log(`share pages: ${all.length}`)
    },
  }
}
