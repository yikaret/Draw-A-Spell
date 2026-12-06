import { describe, expect, it } from 'vitest';
import {
  endTurnForTest, neighborsFor, refreshUnitArtifactPassives, startGameForTest,
  strikeDamagePlus, unitAbilityValueNow, unitIsSilenced, type Game, type Token,
} from './App';
import { runSpell } from './abilities/spells';

function setup(): Game {
  const avatar = (id: string) => ({ id, kind: 'Avatar', code: 'SORCERER', name: 'Sorcerer', element: 'Air', power: 1, life: 20 } as const);
  const game = startGameForTest({
    avatars: { 1: { card: avatar('avatar-a') }, 2: { card: avatar('avatar-b') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  for (const [y, row] of game.board.entries()) for (const [x, cell] of row.entries()) {
    cell.site = { id: `site-${x}-${y}`, type: 'Site', name: 'Spire', elements: ['Air'], isWater: false, controller: y > 1 ? 1 : 2 };
  }
  game.turnNumber = 3;
  return game;
}

function minion(game: Game, id: string, overrides: Partial<Token> = {}): Token {
  const unit: Token = { id, kind: 'Token', player: 1, name: id, element: 'Earth', power: 2, x: 1, y: 2,
    region: 'surface', tapped: false, carrying: [], ...overrides };
  game.board[unit.y][unit.x].units.push(unit);
  return unit;
}

const witchingHour = (game: Game) => runSpell(game, 1, { name: 'Witching Hour' }, { kind: 'immediate' });
const airborne = (game: Game, unit: Token | Game['avatars'][1]) => unitAbilityValueNow(game, unit, 'airborne') > 0;

describe('Witching Hour', () => {
  it('gives only qualifying allies, including the caster’s Avatar, diagonal movement and +1 power this turn', async () => {
    const game = setup();
    const [avatar, enemyAvatar] = [game.avatars[1], game.avatars[2]];
    const wizard = minion(game, 'Wizard', { spellcaster: true });
    const demon = minion(game, 'Demon', { subTypes: ['Demon'] });
    const spirit = minion(game, 'Spirit', { subTypes: ['Spirit'] });
    const mundane = minion(game, 'Mundane');
    const enemyWizard = minion(game, 'Enemy Wizard', { player: 2, spellcaster: true });
    const diagonal = () => neighborsFor(avatar, game).some(pos => pos.x === avatar.x + 1 && pos.y === avatar.y - 1);
    expect(diagonal()).toBe(false);

    expect(await witchingHour(game)).toBe(true);
    expect(strikeDamagePlus(game, avatar)).toBe(2);
    expect(diagonal()).toBe(true);
    expect(strikeDamagePlus(game, enemyAvatar)).toBe(1);
    expect(airborne(game, enemyAvatar)).toBe(false);
    for (const unit of [wizard, demon, spirit]) {
      expect(strikeDamagePlus(game, unit)).toBe(3);
      expect(airborne(game, unit)).toBe(true);
    }
    for (const unit of [mundane, enemyWizard]) {
      expect(strikeDamagePlus(game, unit)).toBe(2);
      expect(airborne(game, unit)).toBe(false);
    }

    endTurnForTest(game);
    expect(game.turn).toBe(2);
    expect(diagonal()).toBe(false);
    expect(strikeDamagePlus(game, avatar)).toBe(1);
    expect(airborne(game, wizard)).toBe(false);
    expect(strikeDamagePlus(game, wizard)).toBe(2);
  });

  it('does not multiply a spell by an oversized ally’s footprint, and multiple casts stack only +1 each', async () => {
    const game = setup();
    const oversized = minion(game, 'Oversized Ally', { size2x2: true, spellcaster: true, subTypes: ['Spirit'] });
    game.board[2][2].units.push(oversized);
    game.board[3][1].units.push(oversized);
    game.board[3][2].units.push(oversized);
    await witchingHour(game);
    expect(strikeDamagePlus(game, oversized)).toBe(3);
    expect(game.log[0]).toContain('2 allies');
    await witchingHour(game);
    expect(strikeDamagePlus(game, oversized)).toBe(4);
    expect(unitAbilityValueNow(game, oversized, 'airborne')).toBe(1);
    endTurnForTest(game);
    expect(strikeDamagePlus(game, oversized)).toBe(2);
    expect(airborne(game, oversized)).toBe(false);
  });

  it('retains granted Airborne under Silence but does not count a silenced printed Spellcaster', async () => {
    const game = setup();
    const spirit = minion(game, 'Silenced Spirit', { subTypes: ['Spirit'] });
    const printedWizard = minion(game, 'Silenced Wizard', { spellcaster: true });
    game.auras.push({ id: 'silence', kind: 'Aura', name: 'Silence', player: 2, cost: 0, threshold: {}, element: 'Air', shape: '2x2', anchor: { x: 1, y: 1 }, effect: { silence: true } });
    expect(unitIsSilenced(game, spirit)).toBe(true);
    expect(unitIsSilenced(game, printedWizard)).toBe(true);
    await witchingHour(game);
    refreshUnitArtifactPassives(game, spirit);
    expect(airborne(game, spirit)).toBe(true);
    expect(strikeDamagePlus(game, spirit)).toBe(3);
    expect(airborne(game, printedWizard)).toBe(false);
    expect(strikeDamagePlus(game, printedWizard)).toBe(2);
    endTurnForTest(game);
    expect(airborne(game, spirit)).toBe(false);
  });

  it('never erases printed or equipment Airborne when Witching Hour expires', async () => {
    const game = setup();
    const printed = minion(game, 'Printed Airborne', { subTypes: ['Spirit'], airborne: true });
    const equipment = minion(game, 'Equipment Airborne', { subTypes: ['Spirit'] });
    await witchingHour(game);
    game.artifacts.push({ id: 'wings', kind: 'Artifact', name: 'Wings of Invention', owner: 1, player: 1,
      x: equipment.x, y: equipment.y, region: equipment.region, carriedBy: equipment.id });
    equipment.carrying.push('wings');
    refreshUnitArtifactPassives(game, equipment);
    endTurnForTest(game);
    expect(airborne(game, printed)).toBe(true);
    expect(airborne(game, equipment)).toBe(true);
    expect(strikeDamagePlus(game, equipment)).toBe(2);
  });

  it('keeps a later Power of Flight grant for its own duration without making Witching Hour permanent', async () => {
    const game = setup();
    const spirit = minion(game, 'Flight Spirit', { subTypes: ['Spirit'] });
    game.decks[1].spellbook.push({ id: 'drawn-spell', kind: 'Spell', name: 'Bless', cost: 2, threshold: {}, element: 'Earth' });
    await witchingHour(game);
    await runSpell(game, 1, { name: 'Power of Flight' }, { kind: 'click', x: spirit.x, y: spirit.y });
    endTurnForTest(game);
    expect(airborne(game, spirit)).toBe(true);
    expect(strikeDamagePlus(game, spirit)).toBe(2);
    endTurnForTest(game);
    expect(game.turn).toBe(1);
    expect(airborne(game, spirit)).toBe(false);
  });
});
