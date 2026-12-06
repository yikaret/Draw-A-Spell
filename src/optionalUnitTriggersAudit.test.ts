import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  availableMana, handleUnitSummoned, killUnitDirect, mapRowToCard, normalizePoolRows,
  spendMana, startGameForTest, withLiveGameProviderForTest, withModalQueueForTest,
  type Card, type Game, type Token,
} from './App';

type Minion = Extract<Card, { kind: 'Unit' }>;
type Modal = Parameters<Parameters<typeof withModalQueueForTest>[0]>[0];
const rows = normalizePoolRows(JSON.parse(readFileSync(new URL('../public/cards.sorcery.pool.json', import.meta.url), 'utf8')));
const minion = (name: string): Minion => {
  const card = mapRowToCard(rows.find(row => row.name === name)!);
  if (card?.kind !== 'Unit') throw new Error(`Missing minion: ${name}`);
  return card;
};
const spell = (id: string): Card => ({ id, kind: 'Spell', name: id, cost: 1, threshold: {}, element: 'Air' });

function setup(): Game {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> =>
    ({ id, kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', element: 'Air', power: 1, life: 20 });
  const game = startGameForTest({
    avatars: { 1: { card: avatar('avatar-1') }, 2: { card: avatar('avatar-2') } },
    decks: { 1: { atlas: [], spellbook: [], collection: [] }, 2: { atlas: [], spellbook: [], collection: [] } },
  });
  game.turn = 1;
  game.turnNumber = 2;
  game.phase = 'Main';
  for (let y = 0; y < game.height; y++) for (let x = 0; x < game.width; x++) {
    game.board[y][x].site = { id: `site-${x}-${y}`, type: 'Site', name: 'Plain', controller: 1, elements: ['Earth'], isWater: false };
  }
  return game;
}

function add(game: Game, name: string, extra: Partial<Token> = {}) {
  const card = minion(name);
  const unit: Token = {
    ...card, kind: 'Token', id: `unit-${card.id}`, player: 1, x: 1, y: 1,
    region: 'surface', tapped: false, carrying: [], summonedThisTurn: false, damage: 0, ...extra,
  };
  (unit as Token & { _srcCard: Card })._srcCard = card;
  game.board[unit.y][unit.x].units.push(unit);
  return { unit, card };
}

async function inspectChoices(game: Game, run: (modals: Modal[]) => Promise<void>) {
  const modals: Modal[] = [];
  await withLiveGameProviderForTest(game, () => withModalQueueForTest(req => modals.push(req), () => run(modals)));
}

function answer(modal: Modal | undefined, value: boolean | number | string | null | object) {
  if (modal?.kind === 'confirm') modal.resolve(value === true);
  else if (modal?.kind === 'single') modal.resolve(value);
  else throw new Error('Expected an optional confirm/select prompt.');
}

const unitsNamed = (game: Game, name: string) => game.board.flat().flatMap(cell => cell.units).filter(unit => unit.name === name);
// The UI helper wraps the modal's promise, and the card resolver awaits it.
const settle = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };

describe('optional minion Genesis and Deathrite choices', () => {
  it.each(['hand', 'deck', null] as const)('Brother Knight offers the source choice %s and leaves skipped cards in place', async (source) => {
    const g = setup(), { unit, card } = add(g, 'Brother Knight');
    const handKnight = minion('Brother Knight'), deckKnight = minion('Brother Knight');
    g.handSpells[1] = [handKnight];
    g.decks[1].spellbook = [deckKnight];
    await inspectChoices(g, async modals => {
      handleUnitSummoned(g, 1, unit, card);
      expect(modals[0]).toMatchObject({ pid: 1, kind: 'single', title: 'Brother Knight — Genesis', allowCancel: true });
      expect(unitsNamed(g, 'Brother Knight')).toHaveLength(1);
      answer(modals[0], source);
      await settle();
      if (source) {
        // The newly summoned Knight's own optional Genesis can be declined.
        expect(modals[1]).toMatchObject({ pid: 1, title: 'Brother Knight — Genesis' });
        answer(modals[1], null);
        await settle();
      }
      expect(unitsNamed(g, 'Brother Knight')).toHaveLength(source ? 2 : 1);
      expect(g.handSpells[1]).toEqual(source === 'hand' ? [] : [handKnight]);
      expect(g.decks[1].spellbook).toEqual(source === 'deck' ? [] : [deckKnight]);
    });
  });

  it.each([true, false])('Rat King resolves the mandatory search while summoning only the accepted rats (pick=%s)', async (pick) => {
    const g = setup(), { unit, card } = add(g, 'Rat King');
    const ratA = minion('Plague Rat'), ratB = minion('Granary Rats');
    const filler = ['f1', 'f2', 'f3', 'f4'].map(spell);
    const later = spell('later');
    g.decks[1].spellbook = [ratA, ratB, ...filler, later];
    await inspectChoices(g, async modals => {
      if (pick) handleUnitSummoned(g, 1, unit, card);
      else killUnitDirect(g, unit);
      const prompt = modals[0];
      expect(prompt).toMatchObject({ pid: 1, kind: 'single', title: `Rat King — ${pick ? 'Genesis' : 'Deathrite'}`, allowCancel: true });
      expect(unitsNamed(g, 'Plague Rat')).toHaveLength(0);
      if (pick) {
        if (prompt.kind !== 'single') throw new Error('Expected rat/site options.');
        const option = prompt.options.find(option => option.label.startsWith('Summon Plague Rat'));
        expect(option).toBeDefined();
        answer(prompt, option!.value as object);
        await settle();
        expect(modals[1]).toMatchObject({ kind: 'single' });
        answer(modals[1], null);
      } else answer(prompt, null);
      await settle();
      expect(unitsNamed(g, 'Plague Rat')).toHaveLength(pick ? 1 : 0);
      expect(unitsNamed(g, 'Granary Rats')).toHaveLength(0);
      expect(g.decks[1].spellbook).toEqual([later, ...(pick ? [] : [ratA]), ratB, ...filler]);
    });
  });

  it('Rat King shows the Mock Court fee and preserves the rat the player cannot afford', async () => {
    const g = setup(), { unit, card } = add(g, 'Rat King');
    const ratA = minion('Plague Rat'), ratB = minion('Granary Rats'), later = spell('later');
    g.decks[1].spellbook = [ratA, ratB, later];
    g.board[0][0].site = { ...g.board[0][0].site!, name: 'Mock Court' };
    spendMana(g, 1, availableMana(g, 1) - 1);
    await inspectChoices(g, async modals => {
      handleUnitSummoned(g, 1, unit, card);
      const prompt = modals[0];
      expect(availableMana(g, 1)).toBe(1);
      if (prompt?.kind !== 'single') throw new Error('Expected rat/site options.');
      const choice = prompt.options.find(option => option.label.startsWith('Summon Plague Rat'));
      expect(choice?.label).toContain('pay (1) mana');
      answer(prompt, choice!.value as object);
      await settle();
      expect(modals).toHaveLength(1);
      expect(availableMana(g, 1)).toBe(0);
      expect(unitsNamed(g, 'Plague Rat')).toHaveLength(1);
      expect(g.decks[1].spellbook).toEqual([ratB, later]);
    });
  });

  it.each(['skip','paid','missing','new Bureau','Court added','Bureau removed during offer','Court raised before consent'] as const)('Estranged Loner: %s at a real Deathrite declaration and physical-copy resolution',async mode=>{
    const g=setup(),{unit}=add(g,'Estranged Loner'),first=minion('Horrible Hybrids'),second={...first,id:first.id+'-2'};
    g.decks[1].collection=[first,second];const b=g.board[0][0].site!,court=g.board[0][1].site!;
    b.name=mode==='new Bureau'?'Plain':'Bureau of Occult Control';b.controller=2;court.name='Mock Court';
    // Printed destination is where the Loner died, even when the site is the opponent's.
    g.board[1][1].site!.controller=2;
    const before=availableMana(g,1),quoted=mode==='new Bureau'?0:2;
    await inspectChoices(g,async modals=>{
      killUnitDirect(g,unit);const decision=modals[0];expect(decision).toMatchObject({kind:'confirm',pid:1,title:'Estranged Loner — Deathrite'});
      expect(g.decks[1].collection).toEqual([first,second]);expect(availableMana(g,1)).toBe(before);
      if(mode==='Bureau removed during offer')b.name='Plain';if(mode==='Court raised before consent')g.board[0][2].site!.name='Mock Court';
      answer(decision,mode!=='skip');await settle();
      if(mode==='skip'||mode==='Court raised before consent'){expect(modals).toHaveLength(1);expect(availableMana(g,1)).toBe(before);expect(g.decks[1].collection).toEqual([first,second]);return;}
      const picker=modals[1];expect(picker).toMatchObject({kind:'single',allowCancel:false});expect(availableMana(g,1)).toBe(before-quoted);
      expect(g.decks[1].collection).toEqual([first,second]);b.name=quoted?'Plain':'Bureau of Occult Control';
      if(mode==='missing')g.decks[1].collection!.splice(1,1,{...second,id:'other'});if(mode==='Court added')g.board[0][2].site!.name='Mock Court';
      answer(picker,second.id);await settle();
      const ok=mode!=='missing' && mode!=='Court added';
      expect(availableMana(g,1)).toBe(before-quoted-(ok?1:0));expect(unitsNamed(g,first.name)).toHaveLength(ok?1:0);
      if(ok){expect(g.decks[1].collection).toEqual([first]);expect(unitsNamed(g,first.name)[0]).toMatchObject({x:1,y:1,player:1,_srcCard:{id:second.id}});}
      else expect(g.decks[1].collection).toHaveLength(2);
    });
  });

  it('Estranged Loner never pays only the Bureau portion when the total is unaffordable', async () => {
    const g = setup(), { unit } = add(g, 'Estranged Loner');
    const hybrid = minion('Horrible Hybrids');
    g.decks[1].collection = [hybrid];
    g.board[0][0].site = { ...g.board[0][0].site!, name: 'Bureau of Occult Control', controller: 2 };
    g.board[0][1].site = { ...g.board[0][1].site!, name: 'Mock Court' };
    spendMana(g, 1, availableMana(g, 1) - 2);
    await inspectChoices(g, async modals => {
      killUnitDirect(g, unit);
      await settle();
      expect(modals).toHaveLength(0);
      expect(availableMana(g, 1)).toBe(2);
      expect(g.decks[1].collection).toEqual([hybrid]);
      expect(unitsNamed(g, 'Horrible Hybrids')).toHaveLength(0);
    });
  });

  it.each([true, false])('Clamor of Harpies teleports before offering a one-way strike (accept=%s)', async (accept) => {
    const g = setup(), { unit, card } = add(g, 'Clamor of Harpies');
    const { unit: prey } = add(g, 'Apprentice Wizard', { player: 2, x: 2, atk: 1, def: 8 });
    await inspectChoices(g, async modals => {
      handleUnitSummoned(g, 1, unit, card);
      expect(modals[0]).toMatchObject({ pid: 1, kind: 'confirm', title: 'Clamor of Harpies — Strike' });
      expect(prey.x).toBe(unit.x);
      expect(prey.damage).toBe(0);
      answer(modals[0], accept);
      await settle();
      expect(prey.damage).toBe(accept ? card.power : 0);
      expect(unit.damage).toBe(0);
    });
  });

  it.each([true, false])('The Lady of the Lake offers a choice even for one Mortal (accept=%s)', async (accept) => {
    const g = setup(), { unit, card } = add(g, 'The Lady of the Lake');
    const mortal = minion('Penitent Knight');
    g.cemetery[1] = [mortal];
    await inspectChoices(g, async modals => {
      handleUnitSummoned(g, 1, unit, card);
      expect(modals[0]).toMatchObject({ pid: 1, kind: 'single', title: 'The Lady of the Lake', allowCancel: true });
      expect(g.cemetery[1]).toEqual([mortal]);
      answer(modals[0], accept ? mortal.id : null);
      await settle();
      expect(g.cemetery[1]).toEqual(accept ? [] : [mortal]);
      expect(unitsNamed(g, 'Penitent Knight')).toHaveLength(accept ? 1 : 0);
      expect(unitsNamed(g, 'The Lady of the Lake')).toHaveLength(accept ? 0 : 1);
      expect(g.decks[1].spellbook.some(c => c.name === card.name)).toBe(accept);
    });
  });

  it('Skeleton Mage can decline the cemetery cast with no Bureau fee and no cards moved', async () => {
    const g = setup(), { unit, card } = add(g, 'Skeleton Mage');
    const magic = spell('Ordinary magic');
    g.cemetery[2] = [magic];
    g.board[0][0].site = { ...g.board[0][0].site!, name: 'Bureau of Occult Control', controller: 2 };
    const before = availableMana(g, 1);
    await inspectChoices(g, async modals => {
      handleUnitSummoned(g, 1, unit, card);
      expect(modals[0]).toMatchObject({ pid: 1, kind: 'single', title: 'Skeleton Mage', allowCancel: true });
      expect(modals[0]?.message).toContain('costs (2)');
      expect(availableMana(g, 1)).toBe(before);
      answer(modals[0], null);
      await settle();
      expect(availableMana(g, 1)).toBe(before);
      expect(g.cemetery[2]).toEqual([magic]);
      expect(g.banished[2]).toEqual([]);
      expect(g.handSpells[1]).toEqual([]);
    });
  });
});
