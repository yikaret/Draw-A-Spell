import { describe, expect, it } from 'vitest';
import {
  activateArchimago, availableMana, endTurnForTest, forcePlaceSite,
  resolveImmediateSpell, resolvePendingPlayOnCell, startGameForTest,
  withLiveGameProviderForTest, withModalQueueForTest, type Card, type Game,
} from './App';
import { registerSpell } from './abilities/spells';

type Pid = 1 | 2;
type Magic = Extract<Card, { kind: 'Spell' }>;
const makeMagic = (name: string, code = 'ARCHIMAGO_TEST_IMMEDIATE', cost = 1, threshold: Magic['threshold'] = { Air: 1 }): Magic => ({
  id: name, name, spellCode: code, kind: 'Spell', cost, element: 'Air', threshold,
});
const avatar = (name: 'Archimago' | 'Sorcerer'): Extract<Card, { kind: 'Avatar' }> => ({
  id: name, name, kind: 'Avatar', code: name === 'Archimago' ? 'ARCHIMAGO' : 'SORCERER', element: 'Air', power: 1, life: 20,
});
const makeGame = (pid: Pid, sources = 2) => {
  const g = startGameForTest({
    avatars: { 1: { card: avatar(pid === 1 ? 'Archimago' : 'Sorcerer') }, 2: { card: avatar(pid === 2 ? 'Archimago' : 'Sorcerer') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  g.turn = pid;
  for (let x = 0; x < sources; x++) forcePlaceSite(g, pid, x, g.avatars[pid].y, {
    id: `Air-${x}`, kind: 'Site', name: `Air-${x}`, elements: ['Air'],
  });
  return g;
};

registerSpell({
  code: 'ARCHIMAGO_TEST_IMMEDIATE', targeting: 'none',
  resolve: ({ state, pid }) => {
    state.avatars[pid].life++;
    return true;
  },
});
registerSpell({
  code: 'ARCHIMAGO_TEST_TARGETED', targeting: 'click-tile',
  resolve: ({ state, pid }, params) => {
    if (params.kind !== 'click' || params.x !== 1 || params.y !== 1) return false;
    (state as any)._targetedCopyCaster = (state as any)._lastCasterId;
    state.avatars[pid].life += 2;
    return true;
  },
});

const auto = (g: Game, pid: Pid, expected: string[], f: () => Promise<unknown>, opts?: { cancelCost?: number; cancelConfirm?: boolean }) => {
  let costChoice = 0;
  return withLiveGameProviderForTest(g, () => withModalQueueForTest(request => {
    if (request.kind === 'single' && request.title.startsWith('Archimago — Magic')) {
      expect(request.pid).toBe(pid);
      expect(request.options.every(option => !option.label.includes('Enemy') && option.label !== 'Not a Magic')).toBe(true);
      const index = costChoice++;
      if (index === opts?.cancelCost) request.resolve(null);
      else {
        const option = request.options.find(candidate => candidate.label === expected[index]);
        if (!option) throw new Error(`No option matching ${expected[index]}`);
        request.resolve(option.value);
      }
    } else if (request.kind === 'single' && request.title === 'Archimago — Cast a Copy') {
      expect(request.pid).toBe(pid);
      expect(request.allowCancel).toBe(false);
      request.resolve(request.options.find(option => option.label === expected[3])?.value ?? request.options[0].value);
    } else if (request.kind === 'single' && request.title === 'Select Spellcaster') {
      request.resolve(request.options.find(option => option.label.includes('Allied Caster'))?.value ?? request.options[0].value);
    } else if (request.kind === 'confirm') request.resolve(!opts?.cancelConfirm);
    else throw new Error(`Unexpected prompt: ${request.title}`);
  }, f));
};

describe('Archimago', () => {
  it.each([1, 2] as const)('banishes exactly the three Magics chosen by P%s and pays to cast the selected copy without tapping', async pid => {
    const g = makeGame(pid);
    const other = pid === 1 ? 2 : 1;
    const selected = ['First', 'Third', 'Fourth', 'Third'];
    const nonMagic: Card = { id: 'not-magic', kind: 'Unit', name: 'Not a Magic', power: 1, cost: 1, element: 'Air', threshold: {}, spellcaster: false };
    g.cemetery[pid] = ['First', 'Second', 'Third', 'Fourth'].map(name => makeMagic(name));
    g.cemetery[pid].push(nonMagic);
    g.cemetery[other].push(makeMagic('Enemy Magic'));
    g.avatars[pid].tapped = true;
    await auto(g, pid, selected, async () => { expect(await activateArchimago(g, pid)).toBe(true); });
    expect(g.cemetery[pid].map(card => card.name)).toEqual(['Second', 'Not a Magic']);
    expect(g.cemetery[other].map(card => card.name)).toEqual(['Enemy Magic']);
    expect(g.banished[pid].map(card => card.id)).toEqual(['First', 'Third', 'Fourth']);
    expect(g.banished[other]).toEqual([]);
    expect(availableMana(g, pid)).toBe(1);
    expect(g.avatars[pid]).toMatchObject({ tapped: true, life: 21 });
    expect(g.spellsCastThisTurn[pid]).toContain('Air');
    expect(g.log.join('\n')).toContain('casts a copy of Third');
    expect(g.handSpells[pid]).toEqual([]);
    expect(await activateArchimago(g, pid)).toBe(false);
  });

  it('can select another spellcaster and resolve a targeted copy once without creating a physical copy', async () => {
    const g = makeGame(1);
    const targeted = makeMagic('Targeted', 'ARCHIMAGO_TEST_TARGETED');
    const other = [makeMagic('Unpayable', undefined, 9), makeMagic('Not Affordable', undefined, 9)];
    g.cemetery[1] = [targeted, ...other];
    g.board[g.avatars[1].y][0].units.push({
      id: 'allied-caster', name: 'Allied Caster', kind: 'Token', spellcaster: true, x: 0, y: g.avatars[1].y,
      player: 1, element: 'Air', region: 'surface', tapped: false, power: 1, carrying: [],
    });
    await auto(g, 1, [targeted.name, ...other.map(c => c.name)], async () => {
      expect(await activateArchimago(g, 1)).toBe(true);
      const prepared = (g as any)._pendingPlay;
      expect(prepared).toMatchObject({ pid: 1, source: 'archimago' });
      expect(prepared.cardId).not.toBe(targeted.id);
      expect(g.avatars[1].tapped).toBe(false);
      expect(availableMana(g, 1)).toBe(2);
      endTurnForTest(g);
      expect(g.turn).toBe(1);
      await resolvePendingPlayOnCell(g, 0, 0);
      expect((g as any)._pendingPlay?.cardId).toBe(prepared.cardId);
      expect(availableMana(g, 1)).toBe(2);
      await resolvePendingPlayOnCell(g, 1, 1);
      await resolvePendingPlayOnCell(g, 1, 1);
      expect(g.avatars[1].life).toBe(22);
      expect((g as any)._targetedCopyCaster).toBe('allied-caster');
      expect(availableMana(g, 1)).toBe(1);
    });
    expect((g as any)._pendingArchimagoCast).toBeUndefined();
    expect(g.cemetery[1]).toEqual([]);
    expect(g.handSpells[1]).toEqual([]);
    expect(g.banished[1].map(c => c.name)).toEqual([targeted.name, ...other.map(c => c.name)]);
  });

  it('retains the banished cost when none can be cast and does not borrow a pending free cast', async () => {
    const g = makeGame(1, 0);
    const cards = [makeMagic('Needs Threshold'), makeMagic('Valor', 'VALOR', 0, {}), makeMagic('Dodge Roll', 'DODGE_ROLL', 0, {})];
    g.cemetery[1] = cards;
    (g as any)._freeSpellCast = { pid: 1, turn: g.turnNumber, used: false };
    await auto(g, 1, cards.map(c => c.name), async () => { expect(await activateArchimago(g, 1)).toBe(true); });
    expect(g.banished[1]).toHaveLength(3);
    expect(g.spellsCastThisTurn[1]).toEqual([]);
    expect((g as any)._pendingArchimagoCast).toBeUndefined();
    expect((g as any)._freeSpellCast.used).toBe(false);
    expect(g.log.join('\n')).toContain('none of the three banished Magics can be cast');
  });

  it('leaves all physical cards alone when paying the cost is cancelled or when off-turn', async () => {
    const g = makeGame(1);
    const cards = ['First', 'Second', 'Third'].map(name => makeMagic(name));
    g.cemetery[1] = cards;
    await auto(g, 1, cards.map(c => c.name), async () => { expect(await activateArchimago(g, 1)).toBe(false); }, { cancelCost: 1 });
    expect(g.cemetery[1]).toEqual(cards);
    expect(g.banished[1]).toEqual([]);
    g.turn = 2;
    expect(await activateArchimago(g, 1)).toBe(false);
    await resolveImmediateSpell(g, 1, cards[0], { source: 'archimago' });
    expect(g.avatars[1].life).toBe(20);
  });

  it('pays Bureau access once, separate from the copy’s casting cost', async () => {
    const g = makeGame(1, 3);
    forcePlaceSite(g, 2, 0, 0, { id: 'bureau', name: 'Bureau of Occult Control', kind: 'Site', elements: ['Air'] });
    g.cemetery[1] = ['First', 'Second', 'Third'].map(name => makeMagic(name));
    await auto(g, 1, ['First', 'Second', 'Third'], async () => { expect(await activateArchimago(g, 1)).toBe(true); });
    expect(availableMana(g, 1)).toBe(0);
    expect(g.banished[1]).toHaveLength(3);
    expect(g.log.filter(message => message.includes('Bureau of Occult Control taxes access'))).toHaveLength(1);
  });

  it('lets the AI select an affordable copy without using human prompts', async () => {
    const g = makeGame(2);
    (g as any)._cpuPlayerIds = [2];
    g.cemetery[2] = [makeMagic('Unaffordable', undefined, 9), makeMagic('No Threshold', undefined, 0, { Fire: 4 }), makeMagic('Valid')];
    expect(await activateArchimago(g, 2)).toBe(true);
    expect(g.banished[2].map(card => card.name)).toEqual(['Valid', 'Unaffordable', 'No Threshold']);
    expect(g.avatars[2].life).toBe(21);
    expect(g.avatars[1].life).toBe(20);
    expect(availableMana(g, 2)).toBe(1);
  });

  it('deduplicates overlapping attempts to resolve the same prepared copy', async () => {
    const g = makeGame(1);
    let start!: () => void;
    let finish!: () => void;
    const running = new Promise<void>(resolve => { start = resolve; });
    const done = new Promise<void>(resolve => { finish = resolve; });
    registerSpell({
      code: 'ARCHIMAGO_TEST_ASYNC',
      targeting: 'click-tile',
      async resolve({ state, pid }) {
        start();
        await done;
        state.avatars[pid].life++;
        return true;
      },
    });
    const cards = [makeMagic('Async', 'ARCHIMAGO_TEST_ASYNC'), makeMagic('First', undefined, 9), makeMagic('Second', undefined, 9)];
    g.cemetery[1] = cards;
    await auto(g, 1, cards.map(card => card.name), async () => {
      await activateArchimago(g, 1);
      const first = resolvePendingPlayOnCell(g, 1, 1);
      await running;
      try {
        await resolvePendingPlayOnCell(g, 1, 1);
        expect(g.avatars[1].life).toBe(20);
      } finally {
        finish();
      }
      await first;
    });
    expect(g.avatars[1].life).toBe(21);
    expect(availableMana(g, 1)).toBe(1);
    expect(g.banished[1]).toHaveLength(3);
  });
});
