import { describe, expect, it, vi } from 'vitest';
import {
  availableMana, grantWard, handleUnitSummoned, killUnitDirect, moveUnitTo, startGameForTest,
  withLiveGameProviderForTest, withModalQueueForTest, type Card, type Game, type Token,
} from './App';
import { runSpell } from './abilities/spells';

function setup(): Game {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
    id, kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', element: 'Earth', life: 20, power: 1,
  });
  const game = startGameForTest({
    avatars: { 1: { card: avatar('p1') }, 2: { card: avatar('p2') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  game.turn = 1;
  game.turnNumber = 3;
  game.phase = 'Main';
  game.viewRegion = 'surface';
  for (const [y, row] of game.board.entries()) for (const [x, cell] of row.entries()) {
    cell.site = { id: `site-${x}-${y}`, type: 'Site', name: 'Plain', controller: 1, elements: ['Earth'], isWater: false };
  }
  return game;
}

function minion(id: string, name: string, types: string[] = [], rarity = 'Exceptional'): Extract<Card, { kind: 'Unit' }> {
  return { id, name, kind: 'Unit', element: 'Earth', cost: 1, power: 3, threshold: {}, rarity, subTypes: types, spellcaster: undefined };
}

function summon(game: Game, name: string, x = 1, y = 1, region: Token['region'] = 'surface'): Token {
  const card = minion(`${name}-card`, name);
  const unit: Token = {
    id: name, name, kind: 'Token', x, y, region, player: 1, element: 'Earth', power: 3,
    damage: 0, tapped: false, carrying: [], ...(region === 'void' ? { voidwalk: true } : {}),
  };
  Object.assign(unit, { _srcCard: card });
  game.board[y][x].units.push(unit);
  handleUnitSummoned(game, 1, unit, card);
  return unit;
}

describe('Phase 2 site-bound movement and cemetery access', () => {
  it('Castle Haunt can roam after a Ward saves its departure, but dies after leaving home again', () => {
    const g = setup();
    const haunt = summon(g, 'Castle Haunt');
    grantWard(haunt, 1, g);
    expect(moveUnitTo(g, haunt, 2, 1, 'surface')).toBe(true);
    expect(haunt).not.toHaveProperty('_ward');
    expect(moveUnitTo(g, haunt, 3, 1, 'surface')).toBe(true);
    expect(g.board[1][3].units).toContain(haunt);
    moveUnitTo(g, haunt, 2, 1, 'surface');
    moveUnitTo(g, haunt, 1, 1, 'surface');
    expect(moveUnitTo(g, haunt, 2, 1, 'surface')).toBe(true);
    expect(g.board[1][2].units).not.toContain(haunt);
    expect(g.cemetery[1].map(card => card.name)).toContain('Castle Haunt');
  });

  it('Castle Haunt summoned in a true void has no summoning site', () => {
    const g = setup();
    g.board[1][1].site = null;
    g.board[1][2].site = null;
    const haunt = summon(g, 'Castle Haunt', 1, 1, 'void');
    expect(haunt).not.toHaveProperty('_castleHauntHome');
    expect(moveUnitTo(g, haunt, 2, 1, 'void')).toBe(true);
    expect(g.board[1][2].units).toContain(haunt);
  });

  it('Carrion Beetles let their controller choose three particular cards from a single cemetery', async () => {
    const g = setup();
    g.cemetery[1] = [minion('friend', 'Protected friend')];
    g.cemetery[2] = [1, 2, 3, 4].map(n => minion(`c${n}`, `Card ${n}`));
    await withModalQueueForTest(req => {
      expect(req.pid).toBe(1);
      if (req.kind === 'single') req.resolve(2);
      else if (req.kind === 'multi') req.resolve(['c2', 'c3', 'c4']);
      else throw new Error(`Unexpected choice: ${req.title}`);
    }, async () => {
      summon(g, 'Carrion Beetles');
      await vi.waitFor(() => expect(g.banished[2].map(card => card.id)).toEqual(['c2', 'c3', 'c4']));
    });
    expect(g.cemetery[1].map(card => card.id)).toEqual(['friend']);
    expect(g.cemetery[2].map(card => card.id)).toEqual(['c1']);
  });

  it('Carrion Beetles respects Wormelow Tump and pays one Bureau fee for the whole effect', async () => {
    const g = setup();
    Object.assign(g.board[0][0].site!, { name: 'Wormelow Tump', controller: 2 });
    Object.assign(g.board[0][1].site!, { name: 'Bureau of Occult Control', controller: 2 });
    g.cemetery[1] = [1, 2, 3].map(n => minion(`c${n}`, `Card ${n}`));
    g.cemetery[2] = [minion('protected', 'Protected enemy card')];
    const mana = availableMana(g, 1);
    let prompts = 0;
    await withModalQueueForTest(req => {
      prompts++;
      if (req.kind !== 'confirm') throw new Error(`Unexpected choice: ${req.title}`);
      req.resolve(true);
    }, async () => {
      summon(g, 'Carrion Beetles');
      await vi.waitFor(() => expect(g.banished[1]).toHaveLength(3));
    });
    expect(prompts).toBe(1);
    expect(availableMana(g, 1)).toBe(mana - 2);
    expect(g.cemetery[2].map(card => card.id)).toEqual(['protected']);
  });

  it('a Carrionette-raised enemy minion goes back to its original owner’s cemetery when killed', async () => {
    const g = setup();
    const dead = minion('dead', 'Enemy Revenant', ['Undead']);
    g.cemetery[2].push(dead);
    const { x, y } = g.avatars[1];
    Object.assign(g, { _lastCasterId: 'AVATAR' });
    await withModalQueueForTest(req => {
      if (req.kind !== 'single') throw new Error(`Unexpected choice: ${req.title}`);
      req.resolve(0);
    }, async () => {
      expect(await runSpell(g, 1, { name: 'Carrionette' }, { kind: 'click', x, y })).toBe(true);
      await vi.waitFor(() => expect(g.board[y][x].units.some(unit => unit.name === dead.name)).toBe(true));
    });
    expect(g.cemetery[2]).not.toContain(dead);
    const raised = g.board[y][x].units.find(unit => unit.name === dead.name)!;
    expect(raised.player).toBe(1);
    killUnitDirect(g, raised);
    expect(g.cemetery[1]).toHaveLength(0);
    expect(g.cemetery[2].map(card => card.name)).toEqual([dead.name]);
  });
});

describe('Call to War private spellbook searches', () => {
  it.each([true, false])('requires a real choice even for one match (find recruit: %s)', async find => {
    const g = setup();
    const recruit = minion('recruit', 'Ready Mortal', ['Mortal']);
    const other = minion('immortal', 'False match', ['Immortal']);
    g.decks[1].spellbook.push(recruit, other);
    await withModalQueueForTest(req => {
      if (req.kind !== 'single') throw new Error(`Unexpected choice: ${req.title}`);
      expect(req.pid).toBe(1);
      expect(req.options.map(option => option.value)).toEqual([recruit.id]);
      req.resolve(find ? recruit.id : null);
    }, async () => {
      expect(await runSpell(g, 1, { name: 'Call to War' }, { kind: 'immediate' })).toBe(true);
    });
    expect(g.handSpells[1]).toEqual(find ? [recruit] : []);
    expect(g.decks[1].spellbook).toContain(other);
    expect(g.log).toContain('Spellbook shuffled.');
  });

  it('cannot take a replacement at the same deck index when a chosen recruit has left the spellbook', async () => {
    const g = setup();
    const chosen = minion('chosen', 'Chosen Mortal', ['Mortal']);
    const other = minion('other', 'Other Mortal', ['Mortal']);
    g.decks[1].spellbook.push(chosen, other);
    const live = structuredClone(g);
    let state = g;
    await withLiveGameProviderForTest(() => state, () => withModalQueueForTest(req => {
      if (req.kind !== 'single') throw new Error(`Unexpected choice: ${req.title}`);
      live.decks[1].spellbook.shift();
      state = live;
      req.resolve(chosen.id);
    }, () => runSpell(g, 1, { name: 'Call to War' }, { kind: 'immediate' })));
    expect(live.decks[1].spellbook).toEqual([other]);
    expect(live.handSpells[1]).toHaveLength(0);
  });
});

it('Browse looks at seven spells, leaving the remaining cards in the spellbook', async () => {
  const g = setup();
  const cards = Array.from({ length: 9 }, (_, i) => minion(`spell-${i}`, `Spell ${i}`));
  g.decks[1].spellbook.push(...cards);
  expect(await runSpell(g, 1, { name: 'Browse' }, { kind: 'immediate' })).toBe(true);
  expect(g).toMatchObject({ _lookX: { cards: cards.slice(0, 7), toTake: 1, putRest: 'bottom' } });
  expect(g.decks[1].spellbook).toEqual(cards.slice(7));
});

it('Candlemas Monks does not recursively enter an end phase already in progress', () => {
  const g = setup();
  const monks = summon(g, 'Candlemas Monks');
  g.phase = 'End';
  killUnitDirect(g, monks);
  expect(g.cemetery[1].map(card => card.name)).toContain('Candlemas Monks');
  expect(g.log).not.toContain('Candlemas Monks — Deathrite: proceed to end phase.');
  expect(g.turn).toBe(1);
  expect(g.phase).toBe('End');
});
