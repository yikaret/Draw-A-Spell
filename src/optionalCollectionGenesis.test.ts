import { describe, expect, it } from 'vitest';
import {
  availableMana, placeSite, spendMana, startGameForTest, withLiveGameProviderForTest, withModalQueueForTest,
  type Card, type Game, type Site,
} from './App';

const cases = [
  ['Forlorn Keep', 'Penitent Knight', 'Earth'],
  ['Forsaken Crypt', 'Ghoul', 'Air'],
  ['Peculiar Port', 'Horrible Hybrids', 'Water'],
  ['Molten Maar', 'Hellhounds', 'Fire'],
] as const;

type SiteCase = (typeof cases)[number];
type Prompt = Parameters<Parameters<typeof withModalQueueForTest>[0]>[0];
const settleGenesis = () => new Promise<void>(resolve => setImmediate(resolve));

function fixture([siteName, unitName, element]: SiteCase) {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> =>
    ({ id, kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', element: 'Air', power: 1, life: 20 });
  const game = startGameForTest({
    avatars: { 1: { card: avatar('one') }, 2: { card: avatar('two') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  const support = (name: string, controller: 1 | 2, elements: Site['elements'] = []): Site =>
    ({ id: name, type: 'Site', name, controller, elements, isWater: elements.includes('Water') });
  for (let x = 0; x < 5; x++) game.board[2][x].site = support(`Support ${x}`, 1, [element]);
  const { x, y } = game.avatars[1];
  const site: Extract<Card, { kind: 'Site' }> = { id: 'atlas-site', kind: 'Site', name: siteName, elements: [element] };
  const unit: Extract<Card, { kind: 'Unit' }> = {
    id: 'collection-minion', name: unitName, kind: 'Unit', rarity: 'Ordinary',
    element, cost: 3, power: 3, threshold: { [element]: 1 }, spellcaster: undefined,
  };
  game.handAtlas[1] = [site];
  game.decks[1].collection = [unit];
  (game as Game & { _pendingSiteMode?: { pid: number; cardId: string } })._pendingSiteMode = { pid: 1, cardId: site.id };
  return { game, unit, x, y, support, place: () => placeSite(game, 1, x, y) };
}

function choice(request: Prompt | undefined) {
  expect(request?.kind).toBe('single');
  if (request?.kind !== 'single') throw new Error('Expected an optional Genesis choice');
  expect(request.pid).toBe(1);
  expect(request.allowCancel).toBe(true);
  return request;
}

describe('optional Collection-casting Site Genesis', () => {
  it.each(cases.map(entry => [entry[0], entry] as const))('%s always lets a human decline even with one match', async (_name, entry) => {
    const { game, unit, x, y, place } = fixture(entry);
    let prompt: Prompt | undefined;
    await withModalQueueForTest(req => { prompt = req; }, async () => {
      const before = availableMana(game, 1);
      place();
      const select = choice(prompt);
      expect(select.options).toEqual([{ label: `Cast ${unit.name} — 3 mana`, value: unit.id }]);
      expect(availableMana(game, 1)).toBe(before + 1);
      expect(game.decks[1].collection).toEqual([unit]);
      expect(game.board[y][x].units.some(u => u.name === unit.name)).toBe(false);
      select.resolve(null);
      await settleGenesis();
      expect(availableMana(game, 1)).toBe(before + 1);
      expect(game.decks[1].collection).toEqual([unit]);
      expect(game.board[y][x].site?.name).toBe(entry[0]);
      expect(game.board[y][x].units.some(u => u.name === unit.name)).toBe(false);
      expect(game.log.some(line => line.includes('Genesis declined.'))).toBe(true);
    });
  });

  it.each(cases.map(entry => [entry[0], entry] as const))('%s quotes and pays the cast, Mock Court, and Bureau costs once, only after choosing', async (_name,entry) => {
    const { game, unit, x, y, place, support } = fixture(entry);
    game.board[0][0].site = support('Bureau of Occult Control', 2);
    game.board[0][1].site = support('Mock Court', 2, ['Air']);
    const unchosen = { ...unit, id: 'other-printing' };
    game.decks[1].collection = [unchosen, unit];
    let prompt: Prompt | undefined;

    await withModalQueueForTest(req => { prompt = req; }, async () => {
      place();
      const select = choice(prompt);
      const before = availableMana(game, 1);
      expect(before).toBe(6);
      expect(select.options).toHaveLength(2);
      expect(select.options[1].label).toBe(`Cast ${unit.name} — 6 mana`);
      select.resolve(unit.id);
      await settleGenesis();
      expect(availableMana(game, 1)).toBe(0);
      expect(game.decks[1].collection).toEqual([unchosen]);
      expect(game.board[y][x].units.filter(u => u.kind === 'Token')).toMatchObject([
        { name: unit.name, _srcCard: { id: unit.id } },
      ]);
      expect(game.spellsCastThisTurn[1]).toEqual([unit.element]);
      expect(game.log.filter(line => line.includes('Bureau of Occult Control taxes'))).toHaveLength(1);
    });
  });

  it.each(cases.map(entry => [entry[0], entry] as const))('%s does not pay the Bureau access fee on decline or when the full cost is unavailable', async (_name,entry) => {
    for (const cannotAfford of [false, true]) {
      const { game, unit, place, support } = fixture(entry);
      game.board[0][0].site = support('Bureau of Occult Control', 2);
      if (cannotAfford) spendMana(game, 1, 2);
      let prompt: Prompt | undefined;
      await withModalQueueForTest(req => { prompt = req; }, async () => {
        const before = availableMana(game, 1);
        place();
        if (cannotAfford) expect(prompt).toBeUndefined();
        else choice(prompt).resolve(null);
        await settleGenesis();
        expect(availableMana(game, 1)).toBe(before + 1);
        expect(game.decks[1].collection).toEqual([unit]);
        expect(game.log.some(line => line.includes('Bureau of Occult Control taxes'))).toBe(false);
      });
    }
  });

  it('does not silently agree to a higher cost or spend after the turn changes', async () => {
    for (const change of ['tax', 'turn', 'site', 'card'] as const) {
      const { game, unit, x, y, place, support } = fixture(cases[0]);
      let prompt: Prompt | undefined;
      await withModalQueueForTest(req => { prompt = req; }, async () => {
        await withLiveGameProviderForTest(game, async () => {
          place();
          const select = choice(prompt);
          if (change === 'tax') game.board[0][0].site = support('Bureau of Occult Control', 2);
          if (change === 'turn') game.turnNumber++;
          if (change === 'site') game.board[y][x].site = support('Replacement', 1, ['Earth']);
          if (change === 'card') game.decks[1].collection = [];
          const before = availableMana(game, 1);
          select.resolve(unit.id);
          await settleGenesis();
          expect(availableMana(game, 1)).toBe(before);
          expect(game.board[y][x].units.some(u => u.name === unit.name)).toBe(false);
        });
      });
    }
  });

  it('resolves a legal AI cast without a human dialog', async () => {
    const { game, unit, x, y, place } = fixture(cases[0]);
    (game as Game & { _cpuPlayerIds?: number[] })._cpuPlayerIds = [1];
    let prompts = 0;
    await withModalQueueForTest(() => { prompts++; }, async () => {
      place();
      expect(prompts).toBe(0);
      expect(game.board[y][x].units.some(u => u.name === unit.name)).toBe(true);
      expect(availableMana(game, 1)).toBe(3);
    });
  });
});
