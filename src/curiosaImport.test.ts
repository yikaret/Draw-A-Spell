import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  fetchCuriosaDeckJson,
  parseCuriosaDeckId,
  parseCuriosaDeckResponse,
} from './curiosaImport'

const EXAMPLE_DECK_ID = 'cmr0zmkay001f04jrwy07jb6r'

const cardRow = (
  name: string,
  type: 'Avatar' | 'Site' | 'Minion' | 'Artifact' | 'Aura' | 'Magic',
  quantity: number,
) => ({
  quantity,
  card: {
    name,
    type,
    category: type === 'Avatar' || type === 'Site' ? type : 'Spell',
  },
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('Curiosa deck import', () => {
  it('accepts the example Curiosa URL and extracts its deck id', () => {
    expect(parseCuriosaDeckId(`https://curiosa.io/decks/${EXAMPLE_DECK_ID}`)).toBe(EXAMPLE_DECK_ID)
    expect(parseCuriosaDeckId(EXAMPLE_DECK_ID)).toBe(EXAMPLE_DECK_ID)
  })

  it('parses Curiosa current tRPC records into the correct DrawASpell zones', () => {
    const parsed = parseCuriosaDeckResponse({
      deck: {
        id: EXAMPLE_DECK_ID,
        name: '1st Place - SorceryFest (128p GC) - iNcontrol',
        avatars: [{ card: { name: 'Archimago' } }],
      },
      decklist: [
        cardRow('Humble Village', 'Site', 4),
        cardRow('Root Spider', 'Minion', 3),
        cardRow('Amethyst Core', 'Artifact', 1),
        cardRow('Lightning Bolt', 'Magic', 4),
      ],
      avatar: cardRow('Archimago', 'Avatar', 1),
      sideboard: [cardRow('Border Militia', 'Magic', 2)],
      maybeboard: [],
    }, EXAMPLE_DECK_ID)

    expect(parsed.deckName).toBe('1st Place - SorceryFest (128p GC) - iNcontrol')
    expect(parsed.avatarName).toBe('Archimago')
    expect(parsed.entries).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'Humble Village', count: 4, category: 'Site', zone: 'atlas' }),
      expect.objectContaining({ name: 'Root Spider', count: 3, category: 'Minion', zone: 'spellbook' }),
      expect.objectContaining({ name: 'Amethyst Core', count: 1, category: 'Artifact', zone: 'spellbook' }),
      expect.objectContaining({ name: 'Lightning Bolt', count: 4, category: 'Magic', zone: 'spellbook' }),
      expect.objectContaining({ name: 'Border Militia', count: 2, category: 'Collection', zone: 'collection' }),
    ]))
    expect(parsed.entries.some((entry) => entry.name === 'Archimago')).toBe(false)
  })

  it('uses the normalized DrawASpell proxy endpoint in production', async () => {
    const fetchMock = vi.fn(async (_input: RequestInfo | URL) => new Response(JSON.stringify({
      deck: { name: 'Proxy test' },
      decklist: [],
      avatar: null,
      sideboard: [],
      maybeboard: [],
    }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }))
    vi.stubGlobal('fetch', fetchMock)

    const result = await fetchCuriosaDeckJson(EXAMPLE_DECK_ID, {
      proxyBase: 'https://drawaspell-ws.example',
    })

    expect(result.deck.name).toBe('Proxy test')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `https://drawaspell-ws.example/curiosa/decks/${EXAMPLE_DECK_ID}`,
    )
  })
})
