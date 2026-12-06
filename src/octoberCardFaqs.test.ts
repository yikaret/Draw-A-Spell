import { describe, expect, it } from 'vitest';
import {
  applyVindictiveNationPenalty,
  collectSiteSnapshots,
  damageUnit,
  enforceLordOfFearDefense,
  startGameForTest,
  withSimultaneousDamage,
  isMinionDisabledHere,
  type Card,
  type Token,
} from './App';
import { runSpell } from './abilities/spells';

const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
  id, kind: 'Avatar', name: 'Sorcerer', element: 'Air', power: 1, life: 20, code: 'SORCERER',
});
const setup = () => startGameForTest({
  avatars: { 1: { card: avatar('a1') }, 2: { card: avatar('a2') } },
  decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
});
const minion = (id: string, name = id, x = 1, y = 1): Token => ({
  id, kind: 'Token', name, element: 'Earth', player: 1, x, y, region: 'surface', tapped: false,
  power: 4, damage: 0, carrying: [],
});

describe('October card FAQ corrections', () => {
  it('Poison Nova has its own Lethal and still draws for Gawain redirecting the simultaneous event', async () => {
    const game = setup();
    const caster = game.avatars[2];
    caster.x = 1;
    caster.y = 2;
    (game as any)._lastCasterId = caster.id;
    const gawain = minion('nova-gawain', 'Sir Gawain', 1, 1);
    const ally = minion('nova-ally', 'Adjacent Ally', 2, 1);
    game.board[1][1].units.push(gawain);
    game.board[1][2].units.push(ally);
    game.decks[1].spellbook.push({ id: 'nova-draw', kind: 'Spell', name: 'Nova Draw', element: 'Air', cost: 1, threshold: {} });
    await runSpell(game, 2, { name: 'Poison Nova', spellCode: 'POISON_NOVA' }, { kind: 'immediate' });
    expect(game.board[1][1].units).not.toContain(gawain);
    expect(game.handSpells[1].map(card => card.name)).toContain('Nova Draw');
    expect(ally.damage).toBe(0);
  });

  it('Outerbound disables interior minions while an oversized edge location satisfies it', () => {
    const game = setup();
    const unit = minion('outerbound', 'Outerbound Test', 2, 1);
    (unit as any).text = 'Outerbound';
    game.board[1][2].units.push(unit);
    expect(isMinionDisabledHere(game, unit)).toBe(true);
    (unit as any)._multiTileLocations = [{ x: 2, y: 1, region: 'surface' }, { x: 2, y: 0, region: 'surface' }];
    expect(isMinionDisabledHere(game, unit)).toBe(false);
    delete (unit as any)._multiTileLocations;
    (game as any)._tempSilencedUnits = { [unit.id]: game.turnNumber };
    expect(isMinionDisabledHere(game, unit)).toBe(false);
  });

  it.each([true, false])('draws for Sir Gawain dying to direct and redirected damage in one event (direct first: %s)', (directFirst) => {
    const game = setup();
    const gawain = minion('gawain', 'Sir Gawain', 1, 1);
    const ally = minion('ally', 'Adjacent Ally', 2, 1);
    game.board[1][1].units.push(gawain);
    game.board[1][2].units.push(ally);
    game.decks[1].spellbook.push({ id: 'drawn', kind: 'Spell', name: 'Drawn Spell', element: 'Air', cost: 1, threshold: {} });
    withSimultaneousDamage(game, () => {
      if (directFirst) damageUnit(game, gawain, 4, { isDamage: true });
      damageUnit(game, ally, 4, { isDamage: true });
      if (!directFirst) damageUnit(game, gawain, 4, { isDamage: true });
    });
    expect(game.handSpells[1].map(card => card.name)).toContain('Drawn Spell');
    expect(game.board[1][1].units).not.toContain(gawain);
    expect(ally.damage).toBe(0);
    expect(game.log.filter(line => line.includes('Sir Gawain falls defending'))).toHaveLength(1);
  });

  it('allows one Lord of Fear defender when the original target stays', () => {
    const game = setup();
    const attacker = minion('fear', 'Lord of Fear');
    const target = minion('target');
    const helper = minion('helper');
    expect(enforceLordOfFearDefense(game, attacker, target, [target, helper])).toEqual([target, helper]);
    expect(game.log.some(line => /cannot fight alone/.test(line))).toBe(false);
  });

  it('reinstates Lord of Fear original target if it withdraws leaving one defender', () => {
    const game = setup();
    const attacker = minion('fear', 'Lord of Fear');
    const target = minion('target');
    const helper = minion('helper');
    expect(enforceLordOfFearDefense(game, attacker, target, [helper])).toEqual([target]);
    expect(game.log[0]).toContain('original attack target');
  });

  it('retains Vindictive Nation protection from before Atlantean Fate modified it', () => {
    const game = setup();
    game.board[1][1].site = {
      id: 'nation', type: 'Site', name: 'Vindictive Nation', controller: 1, elements: ['Earth'], isWater: false,
    };
    const before = collectSiteSnapshots(game).get('nation')!;
    expect(before.protectedByVindictiveNation).toBe(true);
    const nation = game.board[1][1].site!;
    (nation as any)._atlanteanFate = { elements: ['Earth'], isWater: false };
    nation.elements = ['Water'];
    nation.isWater = true;
    nation.floodedByPid = 2;

    expect(applyVindictiveNationPenalty(game, 2, 'modify', before)).toBe(true);
    expect(game.avatars[2].life).toBe(19);
  });

  it('redirects Sir Gawain damage only for adjacent allies', () => {
    const game = setup();
    const gawain = minion('gawain', 'Sir Gawain', 1, 1);
    gawain.power = 10;
    const diagonal = minion('diagonal', 'Diagonal Ally', 2, 2);
    const adjacent = minion('adjacent', 'Adjacent Ally', 2, 1);
    game.board[1][1].units.push(gawain);
    game.board[2][2].units.push(diagonal);
    game.board[1][2].units.push(adjacent);
    damageUnit(game, diagonal, 1, { isDamage: true });
    expect(diagonal.damage).toBe(1);
    expect(gawain.damage).toBe(0);
    damageUnit(game, adjacent, 1, { isDamage: true });
    expect(adjacent.damage).toBe(0);
    expect(gawain.damage).toBe(1);
  });
});
