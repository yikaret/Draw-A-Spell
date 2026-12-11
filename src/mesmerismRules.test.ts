import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  availableMana, beginCastFromHand, buildPlayablePoolRows, grantUnitStealth, grantWard,
  mapRowToCard, normalizePoolRows, resolvePendingPlayOnCell, startGameForTest,
  summonUnitCardAt, unitCannotBeModified, wardCount, withModalQueueForTest,
  type Card, type Game, type Region,
} from './App';
import { runSpell } from './abilities/spells';

const rows = buildPlayablePoolRows(normalizePoolRows(JSON.parse(readFileSync(
  new URL('../public/cards.sorcery.pool.json', import.meta.url), 'utf8',
))));

function card<K extends Card['kind']>(name: string, kind: K): Extract<Card, { kind: K }> {
  const row = rows.find(entry => entry.name === name);
  const result = row && mapRowToCard(row);
  if (!result || result.kind !== kind) throw new Error(`Missing ${kind} card: ${name}`);
  return result as Extract<Card, { kind: K }>;
}

function game(): Game {
  const avatar = card('Sorcerer', 'Avatar');
  const g = startGameForTest({ avatars: { 1: { card: avatar }, 2: { card: avatar } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } } });
  Object.assign(g, { phase: 'Main', turn: 1, turnNumber: 5, firstTurnSiteLock: { 1: false, 2: false }, viewRegion: 'surface' });
  for (const [y, row] of g.board.entries()) for (const [x, cell] of row.entries()) {
    cell.site = { id: `water-${x}-${y}`, type: 'Site', name: 'Water site', controller: 1,
      elements: ['Water'], isWater: true };
  }
  return g;
}

function minion(g: Game, name: string, player: 1 | 2, x: number, y: number, region: Region = 'surface') {
  const token = summonUnitCardAt(g, player, card(name, 'Unit'), x, y, region, { setupOnly: true, bypassPlacement: true });
  if (!token) throw new Error(`Could not stage ${name}`);
  return token;
}

const mesmerism = () => card('Mesmerism', 'Spell');

describe('Mesmerism changes control, not ownership or the target’s state', () => {
  it.each([
    { name: 'The Doom of Dilmun', immutable: true, tapped: false },
    { name: 'Apprentice Wizard', immutable: false, tapped: false },
    { name: 'Apprentice Wizard', immutable: false, tapped: true },
  ])('changes control of $name without tapping, untapping or granting Stealth (was tapped: $tapped)', async ({ name, immutable, tapped }) => {
    const g = game(), target = minion(g, name, 2, 2, 2);
    target.tapped = tapped;
    expect(unitCannotBeModified(g, target)).toBe(immutable);
    expect(Boolean(target.stealth)).toBe(false);

    expect(await runSpell(g, 1, mesmerism(), { kind: 'click', x: 2, y: 2 })).toBe(true);

    expect(target).toMatchObject({ player: 1, _ownerPid: 2, tapped, x: 2, y: 2, region: 'surface' });
    expect(Boolean(target.stealth)).toBe(false);
    expect(unitCannotBeModified(g, target)).toBe(immutable);
  });

  it('can target an allied Stealthed minion without removing its mark', async () => {
    const g = game(), target = minion(g, 'Apprentice Wizard', 1, 2, 2);
    expect(grantUnitStealth(g, target)).toBe(true);
    expect(await runSpell(g, 1, mesmerism(), { kind: 'click', x: 2, y: 2 })).toBe(true);
    expect(target).toMatchObject({ player: 1, stealth: true, tapped: false });
  });

  it('cannot target a Stealthed enemy or a minion below the caster’s region', async () => {
    const g = game(), hidden = minion(g, 'Apprentice Wizard', 2, 2, 2);
    expect(grantUnitStealth(g, hidden)).toBe(true);
    const submerged = minion(g, 'The Doom of Dilmun', 2, 3, 2, 'underwater');
    const spell = mesmerism();
    expect(await runSpell(g, 1, spell, { kind: 'click', x: 2, y: 2 })).toBe(false);
    g.viewRegion = 'underwater';
    expect(await runSpell(g, 1, spell, { kind: 'click', x: 3, y: 2, targetRegion: 'underwater' })).toBe(false);
    expect(hidden.player).toBe(2);
    expect(submerged.player).toBe(2);
  });

  it('commits the cast against an enemy Ward without stealing or tapping the target', async () => {
    const g = game(), target = minion(g, 'Apprentice Wizard', 2, 2, 2);
    expect(grantWard(target, 1, g)).toBe(1);
    const spell = mesmerism();
    g.handSpells[1].push(spell);
    const manaBefore = availableMana(g, 1);
    await beginCastFromHand(g, 1, spell.id);
    await withModalQueueForTest(request => {
      if (request.kind !== 'confirm' || request.title !== 'Confirm Spell Cast') throw new Error(request.title);
      request.resolve(true);
    }, () => resolvePendingPlayOnCell(g, 2, 2));
    expect(target).toMatchObject({ player: 2, tapped: false });
    expect(wardCount(target)).toBe(0);
    expect(availableMana(g, 1)).toBe(manaBefore - spell.cost);
    expect(g.cemetery[1]).toContainEqual(expect.objectContaining({ id: spell.id }));
    expect(g.log).toContain('Ward protects Apprentice Wizard.');
  });

  it('holds the target declaration before paying and does not offer Stealthed enemies on the same square', async () => {
    const g = game();
    const hidden = minion(g, 'Apprentice Wizard', 2, 2, 2);
    grantUnitStealth(g, hidden);
    const doom = minion(g, 'The Doom of Dilmun', 2, 2, 2);
    const exposed = minion(g, 'Mountain Giant', 2, 2, 2);
    const spell = mesmerism();
    g.handSpells[1].push(spell);
    const manaBefore = availableMana(g, 1);
    await beginCastFromHand(g, 1, spell.id);
    await withModalQueueForTest(request => {
      if (request.kind === 'confirm' && request.title === 'Confirm Spell Cast') { request.resolve(true); return; }
      if (request.kind !== 'single' || request.title !== 'Mesmerism') throw new Error(request.title);
      expect(availableMana(g, 1)).toBe(manaBefore);
      expect(request.options.map(option => option.value)).toEqual(expect.arrayContaining([doom.id, exposed.id]));
      expect(request.options.map(option => option.value)).not.toContain(hidden.id);
      request.resolve(doom.id);
    }, () => resolvePendingPlayOnCell(g, 2, 2));
    expect(doom.player).toBe(1);
    expect(exposed.player).toBe(2);
    expect(hidden.player).toBe(2);
    expect(availableMana(g, 1)).toBe(manaBefore - spell.cost);
  });

  it('can only target across the realm edge when the Globe connects the squares', async () => {
    const g = game(), target = minion(g, 'Apprentice Wizard', 2, 2, 0), spell = mesmerism();
    expect(await runSpell(g, 1, spell, { kind: 'click', x: 2, y: 0 })).toBe(false);
    expect(target.player).toBe(2);
    g.artifacts.push({ id: 'globe', kind: 'Artifact', name: 'Magellan Globe',
      owner: 1, player: null, x: 1, y: 1, region: 'surface' });
    expect(await runSpell(g, 1, spell, { kind: 'click', x: 2, y: 0 })).toBe(true);
    expect(target.player).toBe(1);
  });
});
