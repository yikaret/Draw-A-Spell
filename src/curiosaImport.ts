// Curiosa deck import helpers.
//
// This module is intentionally defensive: Curiosa's response shapes can vary depending on
// whether you hit a public endpoint or a local dev proxy. We parse a few common patterns
// and fall back to heuristic extraction.

export class CuriosaImportError extends Error {
  code: string
  constructor(code: string, message: string) {
    super(message)
    this.name = 'CuriosaImportError'
    this.code = code
  }
}

export type CuriosaDeckEntry = {
  name: string
  count: number
  // Optional hint; we can derive from card kind if missing.
  zone?: 'atlas' | 'spellbook' | 'collection'
  category?: 'Aura' | 'Artifact' | 'Minion' | 'Magic' | 'Site' | 'Collection'
}

export function parseCuriosaDeckId(input: string): string {
  const raw = input.trim()
  if (!raw) throw new CuriosaImportError('bad_id', 'Please enter a Curiosa deck id or URL.')

  // Try URL first.
  try {
    const url = new URL(raw)
    const parts = url.pathname.split('/').filter(Boolean)

    // Common: /decks/<id>
    const idx = parts.findIndex((p) => p.toLowerCase() === 'decks')
    if (idx >= 0 && idx + 1 < parts.length) {
      const id = parts[idx + 1]
      if (id && /^[A-Za-z0-9_-]+$/.test(id)) return id
    }

    // Fallback: last segment.
    const last = parts[parts.length - 1]
    if (last && /^[A-Za-z0-9_-]+$/.test(last)) return last
  } catch {
    // Not a URL; fall through.
  }

  if (/^[A-Za-z0-9_-]+$/.test(raw)) return raw
  throw new CuriosaImportError('bad_id', 'That does not look like a valid Curiosa deck id or URL.')
}

type FetchOpts = { proxyBase?: string; debug?: boolean }
type HttpError = Error & { status?: number }

async function fetchJson(url: string, debug = false): Promise<any> {
  if (debug) console.log('[CuriosaImport] fetch', url)
  const res = await fetch(url, { credentials: 'omit' })
  if (!res.ok) {
    const error = new Error(`HTTP ${res.status}`) as HttpError
    error.status = res.status
    throw error
  }

  const text = await res.text()
  try {
    return JSON.parse(text)
  } catch {
    throw new Error('Non-JSON response')
  }
}

function unwrapTrpcData(raw: any): any {
  return raw?.result?.data?.json ?? raw?.result?.data ?? raw?.json ?? raw
}

async function fetchCuriosaTrpcBundle(root: string, deckId: string, debug = false): Promise<any> {
  const input = encodeURIComponent(JSON.stringify({ json: { id: deckId, tracking: false } }))
  const fetchProcedure = async (procedure: string) =>
    unwrapTrpcData(await fetchJson(`${root}/api/trpc/${procedure}?input=${input}`, debug))

  const [deck, decklist, avatar, sideboard, maybeboard] = await Promise.all([
    fetchProcedure('deck.getById'),
    fetchProcedure('deck.getDecklistById'),
    fetchProcedure('deck.getAvatarById'),
    fetchProcedure('deck.getSideboardById'),
    fetchProcedure('deck.getMaybeboardById'),
  ])

  return { deck, decklist, avatar, sideboard, maybeboard }
}

export async function fetchCuriosaDeckJson(deckId: string, opts: FetchOpts = {}): Promise<any> {
  const base = (opts.proxyBase ?? '').replace(/\/$/, '')
  const root = base || 'https://curiosa.io'

  let lastErr: any = null

  // Production uses DrawASpell's normalized worker endpoint. During development,
  // /curiosa-trpc points directly at Curiosa and therefore starts at /api/trpc.
  if (base && !base.endsWith('/curiosa-trpc')) {
    try {
      return await fetchJson(`${root}/curiosa/decks/${encodeURIComponent(deckId)}`, !!opts.debug)
    } catch (err) {
      if ((err as HttpError)?.status === 404) {
        throw new CuriosaImportError('not_found', 'Deck not found or is private on Curiosa.')
      }
      lastErr = err
    }
  }

  try {
    return await fetchCuriosaTrpcBundle(root, deckId, !!opts.debug)
  } catch (err) {
    lastErr = err
  }

  for (const url of [`${root}/api/decks/${deckId}`, `${root}/api/decks/${deckId}.json`]) {
    try {
      return await fetchJson(url, !!opts.debug)
    } catch (err) {
      lastErr = err
    }
  }

  const hint = base
    ? `Curiosa import failed via proxy "${base}".`
    : 'Curiosa import failed. A same-origin or configured Curiosa proxy is required.'
  throw new CuriosaImportError('fetch_failed', `${hint}${lastErr ? ` (${String(lastErr)})` : ''}`)
}

function isObj(v: any): v is Record<string, any> {
  return v != null && typeof v === 'object' && !Array.isArray(v)
}

function pickName(obj: any): string | null {
  if (!obj) return null
  if (typeof obj === 'string') return obj
  if (typeof obj.name === 'string') return obj.name
  if (typeof obj.cardName === 'string') return obj.cardName
  if (isObj(obj.card) && typeof obj.card.name === 'string') return obj.card.name
  if (isObj(obj.card) && typeof obj.card.cardName === 'string') return obj.card.cardName
  return null
}

function pickCount(obj: any): number | null {
  if (!obj) return null
  const candidates = ['count', 'qty', 'quantity', 'amount', 'copies', 'num']
  for (const k of candidates) {
    const v = (obj as any)[k]
    if (typeof v === 'number' && isFinite(v)) return v
    if (typeof v === 'string' && v.trim() && !Number.isNaN(Number(v))) return Number(v)
  }
  return null
}

function inferCategoryFromContext(path: string): NonNullable<CuriosaDeckEntry['category']> {
  const p = path.toLowerCase()
  if (p.includes('sideboard') || p.includes('maybeboard') || p.includes('collection')) return 'Collection'
  if (p.includes('site') || p.includes('atlas')) return 'Site'
  if (p.includes('aura')) return 'Aura'
  if (p.includes('artifact')) return 'Artifact'
  if (p.includes('minion')) return 'Minion'
  if (p.includes('magic') || p.includes('spell')) return 'Magic'
  return 'Magic'
}

function inferCategoryFromNode(
  node: Record<string, any>,
  path: string,
): NonNullable<CuriosaDeckEntry['category']> | null {
  const pathCategory = inferCategoryFromContext(path)
  if (pathCategory === 'Collection') return 'Collection'

  const card = isObj(node.card) ? node.card : node
  // Curiosa's category is usually "Spell"; type carries the actual gameplay
  // classification such as Minion, Artifact, Aura, Magic, or Site.
  const raw = String(card.type ?? card.category ?? node.type ?? node.category ?? '').trim().toLowerCase()
  if (raw === 'avatar') return null
  if (raw === 'site') return 'Site'
  if (raw === 'aura') return 'Aura'
  if (raw === 'artifact') return 'Artifact'
  if (raw === 'minion' || raw === 'unit') return 'Minion'
  if (raw === 'magic' || raw === 'spell') return 'Magic'
  return pathCategory
}

function inferZoneFromCategory(cat: CuriosaDeckEntry['category']): CuriosaDeckEntry['zone'] | undefined {
  if (cat === 'Site') return 'atlas'
  if (cat === 'Collection') return 'collection'
  return 'spellbook'
}

export function extractCuriosaCategoryLists(
  raw: any
): Record<'Aura' | 'Artifact' | 'Minion' | 'Magic' | 'Site' | 'Collection', CuriosaDeckEntry[]> {
  const acc: Record<
    'Aura' | 'Artifact' | 'Minion' | 'Magic' | 'Site' | 'Collection',
    Map<string, CuriosaDeckEntry>
  > = {
    Aura: new Map(),
    Artifact: new Map(),
    Minion: new Map(),
    Magic: new Map(),
    Site: new Map(),
    Collection: new Map(),
  }

  const seen = new Set<any>()

  function add(cat: NonNullable<CuriosaDeckEntry['category']>, name: string, count: number) {
    const key = name.trim()
    if (!key) return
    const map = acc[cat]
    const prev = map.get(key)
    if (prev) {
      prev.count += count
    } else {
      map.set(key, { name: key, count, category: cat, zone: inferZoneFromCategory(cat) })
    }
  }

  function walk(node: any, path: string) {
    if (node == null) return
    if (typeof node !== 'object') return
    if (seen.has(node)) return
    seen.add(node)

    if (Array.isArray(node)) {
      for (let i = 0; i < node.length; i++) walk(node[i], `${path}[${i}]`)
      return
    }

    const name = pickName(node)
    const count = pickCount(node)
    if (name && count != null) {
      const cat = inferCategoryFromNode(node, path)
      if (cat) add(cat, name, count)
    }

    for (const [k, v] of Object.entries(node)) {
      walk(v, path ? `${path}.${k}` : k)
    }
  }

  walk(raw, '')

  const toArr = (m: Map<string, CuriosaDeckEntry>) =>
    Array.from(m.values()).sort((a, b) => a.name.localeCompare(b.name))

  return {
    Aura: toArr(acc.Aura),
    Artifact: toArr(acc.Artifact),
    Minion: toArr(acc.Minion),
    Magic: toArr(acc.Magic),
    Site: toArr(acc.Site),
    Collection: toArr(acc.Collection),
  }
}

function findAvatarName(raw: any): string | null {
  const seen = new Set<any>()

  function walk(node: any): string | null {
    if (node == null) return null
    if (typeof node === 'string') return null
    if (typeof node !== 'object') return null
    if (seen.has(node)) return null
    seen.add(node)

    if (Array.isArray(node)) {
      for (const it of node) {
        const found = walk(it)
        if (found) return found
      }
      return null
    }

    for (const key of ['avatarName', 'avatar', 'avatar_name', 'commander', 'avatars']) {
      const v = (node as any)[key]
      if (typeof v === 'string') return v
      if (isObj(v) && typeof v.name === 'string') return v.name
      if (isObj(v) && isObj(v.card) && typeof v.card.name === 'string') return v.card.name
      if (Array.isArray(v)) {
        const first = v.find((entry) => isObj(entry) && (
          typeof entry.name === 'string' ||
          (isObj(entry.card) && typeof entry.card.name === 'string')
        ))
        if (isObj(first) && typeof first.name === 'string') return first.name
        if (isObj(first) && isObj(first.card) && typeof first.card.name === 'string') return first.card.name
      }
    }

    for (const [k, v] of Object.entries(node)) {
      if (k.toLowerCase().includes('avatar')) {
        if (typeof v === 'string') return v
        if (isObj(v) && typeof v.name === 'string') return v.name
      }
      const found = walk(v)
      if (found) return found
    }

    return null
  }

  return walk(raw)
}

function findDeckName(raw: any): string | null {
  const candidates = [
    raw?.deck?.name,
    raw?.name,
    unwrapTrpcData(raw)?.name,
  ]
  const found = candidates.find((value) => typeof value === 'string' && value.trim())
  return typeof found === 'string' ? found.trim() : null
}

export function parseCuriosaDeckResponse(
  raw: any,
  deckId?: string
): { entries: CuriosaDeckEntry[]; avatarName: string | null; deckName: string | null } {
  // Try extracting categories; it's the most robust approach across unknown shapes.
  const lists = extractCuriosaCategoryLists(raw)
  const entries = [
    ...lists.Site,
    ...lists.Magic,
    ...lists.Aura,
    ...lists.Artifact,
    ...lists.Minion,
    ...lists.Collection,
  ].map(({ name, count, zone, category }) => ({ name, count, zone, category }))

  if (entries.length === 0) {
    const idNote = deckId ? ` for deck "${deckId}"` : ''
    throw new CuriosaImportError('parse_failed', `Could not parse Curiosa deck contents${idNote}.`)
  }

  const avatarName = findAvatarName(raw)
  const deckName = findDeckName(raw)
  return { entries, avatarName, deckName }
}
