import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { fetchLocalPool, type Card } from '../App';
import { QUEST_AVATAR_RANKING, QUEST_ENCOUNTERS, QUEST_STARTER } from './catalog';

const rarityLimits: Record<string, number> = { Ordinary: 4, Exceptional: 3, Elite: 2, Unique: 1 };
let pool: Map<string, Card>;

beforeAll(async () => {
  const data = readFileSync(new URL('../../public/cards.sorcery.pool.json', import.meta.url), 'utf8');
  vi.stubGlobal('fetch', vi.fn(async () => new Response(data)));
  try {
    pool = new Map((await fetchLocalPool()).map(card => [card.name, card]));
  } finally {
    vi.unstubAllGlobals();
  }
});

describe('Quest ladder catalog', () => {
  it('ranks each launchable printed Avatar once and uses the top-ranked one as the only boss', () => {
    const avatarNames = [...pool.values()].filter(card => card.kind === 'Avatar').map(card => card.name).sort();
    expect(QUEST_AVATAR_RANKING.map(rank => rank.name).sort()).toEqual(avatarNames);
    const boss = QUEST_ENCOUNTERS.filter(encounter => encounter.boss);
    expect(boss).toEqual([QUEST_ENCOUNTERS[QUEST_ENCOUNTERS.length - 1]]);
    expect(boss[0].avatar).toBe(QUEST_AVATAR_RANKING[0].name);
    expect(QUEST_AVATAR_RANKING[0]).toMatchObject({ name: 'Elementalist', tier: 'S' });
    for (let i = 1; i < QUEST_AVATAR_RANKING.length; i++) {
      expect(QUEST_AVATAR_RANKING[i].score).toBeLessThanOrEqual(QUEST_AVATAR_RANKING[i - 1].score);
    }
  });

  it.each([QUEST_STARTER, ...QUEST_ENCOUNTERS])('builds a real 30/60 deck for $avatar', deck => {
    expect(pool.get(deck.avatar)?.kind).toBe('Avatar');
    expect(deck.atlas).toHaveLength(30);
    expect(deck.spellbook).toHaveLength(60);
    const counts = new Map<string, number>();
    const affinities = new Set<string>();
    for (const name of deck.atlas) {
      const card = pool.get(name);
      expect(card?.kind, name).toBe('Site');
      if (card?.kind === 'Site') for (const element of card.elements) affinities.add(element);
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    for (const name of deck.spellbook) {
      const card = pool.get(name);
      expect(card, name).toBeDefined();
      expect(['Avatar', 'Site'], name).not.toContain(card?.kind);
      if (card && 'threshold' in card) {
        for (const [element, needed] of Object.entries(card.threshold ?? {})) {
          if (needed > 0) expect(affinities.has(element), `${name} needs ${element}`).toBe(true);
        }
      }
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    for (const [name, count] of counts) {
      const card = pool.get(name);
      const rarity = card && 'rarity' in card ? card.rarity : undefined;
      expect(count, name).toBeLessThanOrEqual(rarityLimits[rarity ?? ''] ?? 4);
    }
  });

  it('uses increasing opening life for the first fights and includes actual minions eligible to drop', () => {
    expect(QUEST_ENCOUNTERS.map(encounter => encounter.openingLife ?? 20)).toEqual([14, 17, 20, 20]);
    for (const encounter of QUEST_ENCOUNTERS) {
      expect(pool.get(encounter.reward), encounter.id).toBeDefined();
      expect(QUEST_STARTER.spellbook, encounter.id).not.toContain(encounter.reward);
      expect(encounter.spellbook.some(name => {
        const card = pool.get(name);
        return card?.kind === 'Unit' && (card.rarity === 'Elite' || card.rarity === 'Unique');
      }), encounter.id).toBe(true);
    }
  });
});
