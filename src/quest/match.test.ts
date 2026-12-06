import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { damageUnit, fetchLocalPool, startGameWithConfig, threshold, type Card, type Game, type Token } from '../App';
import { QUEST_ENCOUNTERS } from './catalog';
import { attachQuestMatch, buildQuestDecks } from './match';
import { createQuestProgress, settleQuestEncounter } from './progress';

const cards = new Map<string, Card>();
const findCard = (name: string) => cards.get(name);

beforeAll(async () => {
  const data = readFileSync(new URL('../../public/cards.sorcery.pool.json', import.meta.url), 'utf8');
  vi.stubGlobal('fetch', vi.fn(async () => new Response(data)));
  try {
    for (const card of await fetchLocalPool()) cards.set(card.name, card);
  } finally {
    vi.unstubAllGlobals();
  }
});

function initiate(index: number) {
  const encounter = QUEST_ENCOUNTERS[index];
  const setup = buildQuestDecks(encounter, createQuestProgress(), findCard);
  const game = startGameWithConfig(setup, 'cpu', { skipMulligan: true });
  attachQuestMatch(game, encounter, 'quest-test-player');
  return game;
}

type LootUnitCard = Extract<Card, { kind: 'Unit' }> & { _questLootId?: string };
function enemyMinion(game: Game, card: LootUnitCard, id: string): Token {
  const unit = {
    id, kind: 'Token', name: card.name, player: 2, x: 2, y: 1, region: 'surface',
    element: card.element, power: card.power, atk: card.atk, def: card.def,
    damage: 0, carrying: [], tapped: false, _srcCard: card,
  } satisfies Token & { _srcCard: Card };
  game.board[1][2].units.push(unit);
  return unit;
}

describe('Avatar Quest uses the regular match engine', () => {
  it.each(QUEST_ENCOUNTERS)('starts $avatar with a real deck and the displayed life', encounter => {
    const game = initiate(QUEST_ENCOUNTERS.indexOf(encounter));
    expect(game.avatars[1].name).toBe('Sorcerer');
    expect(game.avatars[2].name).toBe(encounter.avatar);
    expect(game.avatars[2].life).toBe(encounter.openingLife ?? 20);
    expect(game.handAtlas[1]).toHaveLength(3);
    expect(game.handSpells[1]).toHaveLength(3);
    expect(game.quest?.run).toMatchObject({ encounterId: encounter.id, drops: [] });
    if (encounter.boss) expect(threshold(game, 2)).toEqual({ Air: 1, Earth: 1, Fire: 1, Water: 1 });
  });

  it.each(['Cloud City', 'Torshammar Trinket'])('swaps an owned %s into the correct zone', name => {
    const progress = { ...createQuestProgress(), collection: { [name]: 1 }, equippedCard: name };
    const { decks } = buildQuestDecks(QUEST_ENCOUNTERS[1], progress, findCard);
    const zone = findCard(name)?.kind === 'Site' ? decks[1].atlas : decks[1].spellbook;
    expect(zone[zone.length - 1].name).toBe(name);
    expect(decks[1].atlas).toHaveLength(30);
    expect(decks[1].spellbook).toHaveLength(60);
    expect(decks[1].collection).toEqual([]);
  });

  it('banks a real minion drop and the fixed reward only after a real win', () => {
    const game = initiate(0);
    const original = [...game.decks[2].spellbook, ...game.handSpells[2]].find(
      (card): card is LootUnitCard => card.kind === 'Unit' && card.name === 'Askelon Phoenix',
    );
    if (!original?._questLootId) throw new Error('Expected a marked enemy minion');
    expect(original.rarity).toBe('Elite');
    const ghost = enemyMinion(game, { ...original, _questLootId: undefined }, 'token');
    const actual = enemyMinion(game, original, 'original');
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.01);
    try {
      damageUnit(game, ghost, 99, { sourceUnit: game.avatars[1], isRangedStrike: false });
      expect(game.quest?.run.drops).toEqual([]);
      damageUnit(game, actual, 99, { sourceUnit: game.avatars[1], isRangedStrike: false });
      expect(game.quest?.run.drops).toEqual([original.name]);
      const revived = enemyMinion(game, { ...structuredClone(original), id: 'reissued' }, 'revived');
      damageUnit(game, revived, 99, { sourceUnit: game.avatars[1], isRangedStrike: false });
      expect(game.quest?.run.drops).toEqual([original.name]);
      const run = game.quest!.run;
      const progress = createQuestProgress();
      expect(settleQuestEncounter(progress, QUEST_ENCOUNTERS, run, game.winner).awarded).toEqual([]);

      const opponent = game.avatars[2];
      opponent.life = 0;
      opponent.deathsDoor = true;
      game.protectedDD[2] = false;
      damageUnit(game, opponent, 1, { sourceUnit: game.avatars[1], isRangedStrike: false });
      expect(game.winner).toBe(1);
      const verdict = settleQuestEncounter(progress, QUEST_ENCOUNTERS, run, game.winner);
      expect(verdict.awarded).toEqual([QUEST_ENCOUNTERS[0].reward, original.name]);
      expect(settleQuestEncounter(verdict.progress, QUEST_ENCOUNTERS, run, game.winner).awarded).toEqual([]);
    } finally {
      random.mockRestore();
    }
  });
});
