import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  activateDoctorDemetrius, buildPlayablePoolRows, damageUnit, disableUnitUntilNextTurn, grantUnitStealth,
  grantWard, mapRowToCard, moveUnitTo, normalizePoolRows, pickUpArtifacts, startGameForTest,
  strikeDamagePlus, summonUnitCardAt, unitAbilityValueNow, wardCount, withModalQueueForTest,
  type Artifact, type Card, type Game, type Token,
} from './App';

const rows = buildPlayablePoolRows(normalizePoolRows(JSON.parse(readFileSync(
  new URL('../public/cards.sorcery.pool.json', import.meta.url), 'utf8',
))));

function card<K extends Card['kind']>(name: string, kind: K): Extract<Card, { kind: K }> {
  const row = rows.find(entry => entry.name === name);
  const result = row ? mapRowToCard(row) : null;
  if (!result || result.kind !== kind) throw new Error(`Missing ${kind} card: ${name}`);
  return result as Extract<Card, { kind: K }>;
}

function table(): Game {
  const avatar = card('Sorcerer', 'Avatar');
  const g = startGameForTest({ avatars: { 1: { card: avatar }, 2: { card: avatar } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } } });
  for (const [y, row] of g.board.entries()) for (const [x, square] of row.entries()) {
    square.site = { id: `site-${x}-${y}`, type: 'Site', name: 'Steppe', controller: 1, elements: ['Earth'], isWater: false };
  }
  return g;
}

function looseGear(g: Game, bearer: Token, name: string): Artifact {
  const c = card(name, 'ArtifactCard');
  const gear: Artifact = { id: c.id, kind: 'Artifact', name, owner: 1, player: null, carriedBy: null,
    x: bearer.x, y: bearer.y, region: bearer.region, subTypes: c.subTypes, cost: c.cost };
  g.artifacts.push(gear);
  g.board[gear.y][gear.x].artifacts.push(gear);
  return gear;
}

describe('Monks of Kobalsa can be modified by Wards only', () => {
  it('takes one Ward mark, loses it to a hit, and still rejects Stealth, aerial movement, power, and disable grants', async () => {
    const g = table();
    const monks = summonUnitCardAt(g, 1, card('Monks of Kobalsa', 'Unit'), 1, 2, 'surface', { setupOnly: true })!;
    expect(grantWard(monks)).toBe(1);
    expect(grantWard(monks, 1, g)).toBe(1);
    const wings = looseGear(g, monks, 'Wings of Invention');
    const blade = looseGear(g, monks, 'Blade of Thorns');
    await pickUpArtifacts(g, 1, monks.id);
    expect(monks.carrying).toEqual(expect.arrayContaining([wings.id, blade.id]));
    expect(unitAbilityValueNow(g, monks, 'airborne')).toBe(0);
    expect(unitAbilityValueNow(g, monks, 'movementPlus')).toBe(0);
    expect(strikeDamagePlus(g, monks)).toBe(4);
    expect(grantUnitStealth(g, monks)).toBe(false);
    expect(disableUnitUntilNextTurn(g, monks, 1, 'Test disable')).toBe(false);
    damageUnit(g, monks, 1);
    expect(wardCount(monks)).toBe(0);
    expect(monks.damage).toBe(0);
    damageUnit(g, monks, 1);
    expect(monks.damage).toBe(1);
    expect(grantWard(monks, 1, g)).toBe(1);
    expect(grantWard(monks, -1, g)).toBe(0);
  });

  it('offers Monks to Doctor Demetrius but never an otherwise immutable minion without that printed exception', async () => {
    const g = table(), template = card('Monks of Kobalsa', 'Unit');
    const doctor = summonUnitCardAt(g, 1, card('Doctor Demetrius', 'Unit'), 1, 2, 'surface', { setupOnly: true })!;
    const monks = summonUnitCardAt(g, 1, template, 2, 2, 'surface', { setupOnly: true })!;
    const plain = summonUnitCardAt(g, 1, { ...template, id: 'plain-immunity', name: 'Protected minion', text: "Can't be modified." },
      1, 1, 'surface', { setupOnly: true })!;
    await withModalQueueForTest(prompt => {
      if (prompt.kind !== 'single') throw new Error(prompt.title);
      expect(prompt.options.map(option => option.value)).toEqual([monks.id]);
      prompt.resolve(monks.id);
    }, async () => expect(await activateDoctorDemetrius(g, 1, doctor.id)).toBe(true));
    expect(wardCount(monks)).toBe(1);
    expect(grantWard(plain, 1, g)).toBe(0);
  });

  it("accepts Pilgrim's Shrine’s transferred Ward when leaving the site", () => {
    const g = table();
    const monks = summonUnitCardAt(g, 1, card('Monks of Kobalsa', 'Unit'), 1, 2, 'surface', { setupOnly: true })!;
    const shrine = g.board[2][1].site!;
    shrine.name = "Pilgrim's Shrine";
    expect(grantWard(shrine, 1, g)).toBe(1);
    expect(moveUnitTo(g, monks, 2, 2, 'surface')).toBe(true);
    expect(wardCount(monks)).toBe(1);
    expect(wardCount(shrine)).toBe(0);
  });
});
