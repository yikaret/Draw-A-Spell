import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  banishUnitInstance, beginCastFromHand, buildPlayablePoolRows, damageUnit, disableUnitUntilNextTurn,
  effectiveRanged, grantUnitStealth, grantWard, killUnitDirect, mapRowToCard, moveUnitTo, normalizePoolRows,
  pickUpArtifacts, resolvePendingPlayOnCell, settleTriggeredWork, startGameForTest, strikeDamagePlus,
  summonUnitCardAt, unitAbilityValueNow, unitCannotBeModified, unitHasSubtype, unitIsSilenced, withModalQueueForTest,
  type Card, type Game,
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
    square.site = { id: `site-${x}-${y}`, type: 'Site', name: 'Steppe', controller: 1, elements: ['Air'], isWater: false };
  }
  return g;
}

describe('The Doom of Dilmun cannot be modified', () => {
  it.each([
    { bearer: 'The Doom of Dilmun', protected: true },
    { bearer: 'Bluecap Knockers', protected: false },
  ])('resolves the Pallid Bust’s Genesis and Pick Up for $bearer', async ({ bearer, protected: immutable }) => {
    const g = table();
    // Bluecap Knockers names this same compound protection for the site, not
    // for itself. It is a real-card control for both the Bust and the parser.
    const body = summonUnitCardAt(g, 1, card(bearer, 'Unit'), 1, 2, 'surface', { setupOnly: true })!;
    const donor = card('Sling Pixies', 'Unit');
    const bust = card('The Pallid Bust', 'ArtifactCard');
    g.cemetery[2].push(donor);
    g.handSpells[1].push(bust);
    await beginCastFromHand(g, 1, bust.id);
    await withModalQueueForTest(prompt => {
      if (prompt.kind !== 'confirm' || prompt.title !== 'Confirm Artifact Conjure') throw new Error(prompt.title);
      prompt.resolve(true);
    }, () => settleTriggeredWork(g, () => resolvePendingPlayOnCell(g, 0, 2)));
    const relic = g.artifacts.find(a => a.name === bust.name)!;
    expect(relic).toMatchObject({ carriedBy: null, _pallidImprint: { id: donor.id } });
    expect(g.cemetery[2]).not.toContain(donor);
    expect(g.banished[2]).toContainEqual(expect.objectContaining({ id: donor.id }));

    // Move the staged bearer to the conjured relic so it uses ordinary Pick Up.
    expect(moveUnitTo(g, body, 0, 2, 'surface')).toBe(true);
    await pickUpArtifacts(g, 1, body.id);
    expect(relic.carriedBy).toBe(body.id);
    expect(body.carrying).toContain(relic.id);
    expect(unitCannotBeModified(g, body)).toBe(immutable);
    expect(unitAbilityValueNow(g, body, 'airborne')).toBe(immutable ? 0 : 1);
    expect(effectiveRanged(g, body)).toBe(immutable ? 0 : 1);
    expect(unitHasSubtype(g, body, 'Faerie')).toBe(!immutable);
    expect(unitAbilityValueNow(g, body, 'burrowing')).toBe(1);
    if (immutable) {
      expect(unitAbilityValueNow(g, body, 'submerge')).toBe(1);
      expect(unitAbilityValueNow(g, body, 'voidwalk')).toBe(1);
      expect(unitHasSubtype(g, body, 'Monster')).toBe(true);
    }
  });

  it('keeps printed protection against modifications while rejecting direct destruction and banishment', () => {
    const g = table();
    const doom = summonUnitCardAt(g, 1, card('The Doom of Dilmun', 'Unit'), 1, 2, 'surface', { setupOnly: true })!;
    const sister = card('Sister Stefánia', 'Unit');
    summonUnitCardAt(g, 2, sister, 2, 2, 'surface', { setupOnly: true });
    expect(unitIsSilenced(g, doom)).toBe(false);
    expect(disableUnitUntilNextTurn(g, doom, 1, 'Test disable')).toBe(false);
    expect(grantWard(doom, 1, g)).toBe(0);
    expect(grantUnitStealth(g, doom)).toBe(false);
    expect(strikeDamagePlus(g, doom)).toBe(6);
    expect(banishUnitInstance(g, doom)).toBeNull();
    killUnitDirect(g, doom);
    damageUnit(g, doom, 30);
    expect(g.board[2][1].units).toContain(doom);
  });
});
