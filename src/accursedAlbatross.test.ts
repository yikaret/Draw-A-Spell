import { describe, expect, it } from 'vitest';
import {
  fightAsAttack, grantWard, moveUnitTo, startGameForTest, withLiveGameProviderForTest,
  type Artifact, type Card, type Game, type Token,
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
  return game;
}

function minion(
  game: Game, id: string, name: string, owner: Token['player'],
  x: number, y: number, power: number, region: Token['region'] = 'surface',
): Token & { _ownerPid: Token['player']; _srcCard: Extract<Card, { kind: 'Unit' }> } {
  const cell = game.board[y][x];
  cell.site ??= {
    id: `site-${x}-${y}`, type: 'Site', name: 'Test Ground',
    controller: owner, elements: ['Earth'], isWater: false,
  };
  const unit: ReturnType<typeof minion> = {
    id, kind: 'Token', name, player: owner, element: 'Earth', x, y, power, region,
    tapped: false, damage: 0, carrying: [], _ownerPid: owner,
    _srcCard: { id: `card-${id}`, name, kind: 'Unit', element: 'Earth', cost: 1, power, threshold: {}, spellcaster: undefined },
  };
  cell.units.push(unit);
  return unit;
}

function inRealm(game: Game, unit: Token): boolean {
  return game.board.some(row => row.some(cell => cell.units.some(occupant => occupant.id === unit.id)));
}

describe('Accursed Albatross', () => {
  it('curses the killer’s nearby allies by current control after Betrayal, and gets the kill credit itself', async () => {
    const game = setup();
    const killer = minion(game, 'borrowed', 'Borrowed minion', 2, 2, 1, 4);
    killer.tapped = true;
    const albatross = minion(game, 'albatross', 'Accursed Albatross', 2, 2, 2, 1);
    const casterAlly = minion(game, 'a-nearby', 'Caster’s ally', 1, 3, 3, 2);
    const ownerAlly = minion(game, 'b-nearby', 'Original owner’s ally', 2, 1, 1, 2);
    const distantAlly = minion(game, 'a-distant', 'Distant ally', 1, 0, 2, 2);
    const undergroundAlly = minion(game, 'a-underground', 'Underground ally', 1, 2, 2, 2, 'underground');

    await withLiveGameProviderForTest(game, async () => {
      expect(await runSpell(game, 1, { name: 'Betrayal' }, { kind: 'click', x: 2, y: 1 })).toBe(true);
      expect(killer).toMatchObject({ player: 1, _ownerPid: 2, tapped: false });
      expect(moveUnitTo(game, killer, albatross.x, albatross.y, 'surface', { sourcePlayer: 1 })).toBe(true);
      fightAsAttack(game, killer, [albatross], true);
    });

    expect(inRealm(game, albatross)).toBe(false);
    expect(inRealm(game, casterAlly)).toBe(false);
    for (const survivor of [killer, ownerAlly, distantAlly, undergroundAlly]) {
      expect(inRealm(game, survivor), survivor.name).toBe(true);
    }
    expect(game.cemetery[1].map(card => card.id)).toEqual([casterAlly._srcCard.id]);
    expect(game.cemetery[2].map(card => card.id)).toEqual([albatross._srcCard.id]);
    expect(game).toMatchObject({ _lastAllyDeathInfo: { 1: { killerId: albatross.id } } });
  });

  it('directly destroys nearby minions rather than letting Golden Harp reduce the curse to 2 damage', () => {
    const game = setup();
    const killer = minion(game, 'killer', 'Attacker', 1, 2, 2, 4);
    const albatross = minion(game, 'albatross', 'Accursed Albatross', 2, 2, 2, 1);
    const ally = minion(game, 'ally', 'Four-power minion', 1, 3, 2, 4);
    game.artifacts.push({
      id: 'harp', kind: 'Artifact', name: 'Golden Harp', owner: 2, player: null,
      x: 2, y: 1, region: 'surface', carriedBy: null,
    });

    fightAsAttack(game, killer, [albatross], true);

    expect(inRealm(game, albatross)).toBe(false);
    expect(game.log).toContain('Attacker deals 2 strike damage to Accursed Albatross.');
    expect(inRealm(game, ally)).toBe(false);
    expect(ally.damage).toBe(0);
    expect(game.log).toContain('Accursed Albatross destroys Four-power minion.');
  });

  it('allows Ward and Gilded Aegis to replace direct destruction and reports only actual deaths', () => {
    const game = setup();
    const killer = minion(game, 'killer', 'Attacker', 1, 2, 2, 4);
    const albatross = minion(game, 'albatross', 'Accursed Albatross', 2, 2, 2, 1);
    const warded = minion(game, 'warded', 'Warded minion', 1, 1, 2, 2);
    const protectedMinion = minion(game, 'aegis-bearer', 'Aegis bearer', 1, 3, 2, 3);
    const unprotected = minion(game, 'unprotected', 'Unprotected minion', 1, 2, 3, 2);
    grantWard(warded);
    protectedMinion.damage = 1;
    const aegis: Artifact = {
      id: 'aegis', kind: 'Artifact', name: 'Gilded Aegis', owner: 1, player: 1,
      x: protectedMinion.x, y: protectedMinion.y, region: 'surface', carriedBy: protectedMinion.id,
    };
    game.artifacts.push(aegis);
    protectedMinion.carrying.push(aegis.id);

    fightAsAttack(game, killer, [albatross], true);

    expect(inRealm(game, warded)).toBe(true);
    expect(warded).not.toHaveProperty('_ward');
    expect(inRealm(game, protectedMinion)).toBe(true);
    expect(protectedMinion.damage).toBe(0);
    expect(game.artifacts.some(artifact => artifact.id === aegis.id)).toBe(false);
    expect(inRealm(game, unprotected)).toBe(false);
    expect(game.log).toContain('Accursed Albatross destroys Unprotected minion.');
  });
});
