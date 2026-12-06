import { describe, expect, it } from 'vitest';
import {
  damageUnit, encaseWithFrostMage, expireFrostMageIce, grantWard,
  isMinionDisabledHere, moveUnitTo, resolveShatter, startGameForTest, wardCount,
  type Artifact, type Card, type Game, type Token,
} from './App';

function realm(): Game {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
    id, kind: 'Avatar', name: 'Frost Mage', element: 'Water', power: 1, life: 20, code: 'FROST_MAGE',
  });
  const g = startGameForTest({
    avatars: { 1: { card: avatar('frost-p1') }, 2: { card: avatar('frost-p2') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  g.turn = 1;
  g.turnNumber = 3;
  g.phase = 'Main';
  Object.assign(g, { _cpuPlayerIds: [1, 2], _lastCasterId: 'AVATAR' });
  for (const [y, row] of g.board.entries()) for (const [x, cell] of row.entries()) {
    cell.site = { id: `site-${x}-${y}`, type: 'Site', name: 'Threshold Site',
      controller: y < 2 ? 2 : 1, elements: ['Air', 'Water'], isWater: true };
  }
  return g;
}

function minion(g: Game, name: string, player: 1 | 2 = 1): Token {
  const unit: Token & { text?: string } = { id: `unit:${name}`, kind: 'Token', name, player, element: 'Air',
    x: 2, y: 2, region: 'surface', power: 8, damage: 0, tapped: false, carrying: [] };
  if (name === 'Monks of Kobalsa') unit.text = "Can't be modified, except by Wards.";
  g.board[2][2].units.push(unit);
  return unit;
}

describe('Frost Mage: ice protection is separate from disabling', () => {
  it.each([
    ['Monks of Kobalsa', 'cannot be modified'],
    ['Gossamer Ghost', 'cannot be disabled'],
  ])('keeps %s enabled and protected without taking its Ward', async (name, reason) => {
    const g = realm(), unit = minion(g, name);
    expect(grantWard(unit, 1, g)).toBe(1);
    expect(encaseWithFrostMage(g, 1, unit.id)).toBe(true);
    expect(g.log[0]).toContain(`${name} ${reason}, but Frost Mage's ice prevents damage separately`);
    expect(isMinionDisabledHere(g, unit)).toBe(false);
    expect(await resolveShatter(g, 1, unit.x, unit.y, unit.id)).toBe(false);
    damageUnit(g, unit, 2);
    expect(unit.damage).toBe(0);
    expect(wardCount(unit)).toBe(1);
    expireFrostMageIce(g, 2);
    damageUnit(g, unit, 2);
    expect(wardCount(unit)).toBe(1);
    expireFrostMageIce(g, 1);
    damageUnit(g, unit, 2);
    expect(wardCount(unit)).toBe(0);
    damageUnit(g, unit, 2);
    expect(unit.damage).toBe(2);
  });

  it('applies damage prevention to a bearer made immutable by Tabula Rasa', () => {
    const g = realm(), unit = minion(g, 'Bearer');
    const tablet: Artifact = { id: 'tablet', kind: 'Artifact', name: 'Tabula Rasa', owner: 1, player: 1,
      carriedBy: unit.id, x: unit.x, y: unit.y, region: unit.region };
    unit.carrying.push(tablet.id);
    g.artifacts.push(tablet);
    expect(encaseWithFrostMage(g, 1, unit.id)).toBe(true);
    expect(isMinionDisabledHere(g, unit)).toBe(false);
    damageUnit(g, unit, 3);
    expect(unit.damage).toBe(0);
  });

  it('retains the disable on Permafrost after the ice damage protection ends', () => {
    const g = realm(), unit = minion(g, 'Permafrost minion');
    g.board[2][2].site!.name = 'Permafrost';
    expect(encaseWithFrostMage(g, 1, unit.id)).toBe(true);
    expireFrostMageIce(g, 1);
    expect(g.log[0]).toContain('Permafrost keeps it disabled until it leaves');
    expect(isMinionDisabledHere(g, unit)).toBe(true);
    damageUnit(g, unit, 2);
    expect(unit.damage).toBe(2);
    expect(moveUnitTo(g, unit, 1, 2, 'surface', { teleport: true })).toBe(true);
    expect(isMinionDisabledHere(g, unit)).toBe(false);
  });

  it('ends Permafrost’s disable on departure but keeps ice damage protection until thaw', () => {
    const g = realm(), unit = minion(g, 'Permafrost minion');
    g.board[2][2].site!.name = 'Permafrost';
    expect(encaseWithFrostMage(g, 1, unit.id)).toBe(true);
    expect(moveUnitTo(g, unit, 1, 2, 'surface', { teleport: true })).toBe(true);
    expect(isMinionDisabledHere(g, unit)).toBe(false);
    damageUnit(g, unit, 2);
    expect(unit.damage).toBe(0);
    expireFrostMageIce(g, 1);
    damageUnit(g, unit, 2);
    expect(unit.damage).toBe(2);
  });

  it('keeps a second Frost Mage’s effect when the first player’s ice expires', () => {
    const g = realm(), unit = minion(g, 'Twice encased');
    expect(moveUnitTo(g, g.avatars[2], 2, 1, 'surface')).toBe(true);
    expect(encaseWithFrostMage(g, 1, unit.id)).toBe(true);
    g.turn = 2;
    g.turnNumber++;
    expect(encaseWithFrostMage(g, 2, unit.id)).toBe(true);
    expireFrostMageIce(g, 1);
    expect(isMinionDisabledHere(g, unit)).toBe(true);
    damageUnit(g, unit, 2);
    expect(unit.damage).toBe(0);
    expireFrostMageIce(g, 2);
    expect(isMinionDisabledHere(g, unit)).toBe(false);
    damageUnit(g, unit, 2);
    expect(unit.damage).toBe(2);
  });

  it('reads and expires an ice effect in an older saved game', () => {
    const g = realm(), unit = minion(g, 'Previously encased');
    Object.assign(unit, { _frostMageEncasedUntilPid: 1 });
    expect(isMinionDisabledHere(g, unit)).toBe(true);
    damageUnit(g, unit, 2);
    expect(unit.damage).toBe(0);
    expireFrostMageIce(g, 1);
    expect(isMinionDisabledHere(g, unit)).toBe(false);
    damageUnit(g, unit, 2);
    expect(unit.damage).toBe(2);
  });
});
