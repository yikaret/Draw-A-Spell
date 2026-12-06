import { describe, expect, it } from 'vitest';
import {
  damageUnit, effectiveRanged, fight, forcePlaceSite, gainLanceToken, handleUnitSummoned, isSiteWater, neighborsFor,
  refreshUnitArtifactPassives, resolveUnitEntryKeywordAbilities, startGameForTest,
  shootCustomProjectile, unitAbilityValueNow, unitIsSilenced, type Artifact, type Card, type Game, type Token,
} from './App';
import { runSpell } from './abilities/spells';

function setup(): Game {
  const game = startGameForTest({
    avatars: {
      1: { card: { id: 'a1', kind: 'Avatar', name: 'Avatar of Earth', element: 'Earth', power: 1, life: 20, code: 'AVATAR_EARTH' } },
      2: { card: { id: 'a2', kind: 'Avatar', name: 'Avatar of Air', element: 'Air', power: 1, life: 20, code: 'AVATAR_AIR' } },
    },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  game.phase = 'Main';
  game.turn = 1;
  game.turnNumber = 1;
  for (let y = 0; y < game.height; y++) for (let x = 0; x < game.width; x++) {
    game.board[y][x].site = { id: `s-${x}-${y}`, type: 'Site', name: 'Ordinary Site', controller: 1, elements: ['Earth'], isWater: false };
  }
  return game;
}

function addUnit(game: Game, id: string, player: 1 | 2 = 1, overrides: Partial<Token> = {}): Token {
  const unit: Token = { id, kind: 'Token', name: id, element: 'Earth', player, x: 2, y: 1, region: 'surface', tapped: false, atk: 2, def: 20, damage: 0, carrying: [], summonedThisTurn: false, ...overrides };
  (unit as any)._srcCard = { ...unit, id: `${id}-card`, kind: 'Unit', cost: 1, threshold: {}, text: '' };
  game.board[unit.y][unit.x].units.push(unit);
  return unit;
}

function silence(game: Game): void {
  game.auras.push({ id: 'silence', kind: 'Aura', name: 'Silence', player: 2, cost: 0, threshold: {}, element: 'Air', shape: '2x2', anchor: { x: 1, y: 1 }, effect: { silence: true } });
}

function equip(game: Game, unit: Token, name: string): Artifact {
  const artifact: Artifact = { id: `${name}-${game.artifacts.length}`, kind: 'Artifact', name, owner: unit.player, player: unit.player, x: unit.x, y: unit.y, region: unit.region, carriedBy: unit.id };
  game.artifacts.push(artifact);
  unit.carrying.push(artifact.id);
  refreshUnitArtifactPassives(game, unit);
  return artifact;
}

describe('October 2026 Silence and entry keywords', () => {
  it('removes printed Immobile and Airborne, while Entangle Terrain still prevents movement', () => {
    const game = setup();
    const unit = addUnit(game, 'Pudge Butcher', 1, { immobile: true, airborne: true });
    silence(game);
    expect(unitIsSilenced(game, unit)).toBe(true);
    expect(unitAbilityValueNow(game, unit, 'airborne')).toBe(0);
    expect(neighborsFor(unit, game).some(pos => pos.x !== unit.x || pos.y !== unit.y)).toBe(true);
    (unit as any)._immobileUnit = true;
    expect(neighborsFor(unit, game).some(pos => pos.x !== unit.x || pos.y !== unit.y)).toBe(false);
  });

  it('retains Airborne from Power of Flight through Silence and equipment refresh', async () => {
    const game = setup();
    const unit = addUnit(game, 'Foot Soldier');
    silence(game);
    await runSpell(game, 1, { name: 'Power of Flight', spellCode: 'POWER_OF_FLIGHT' }, { kind: 'click', x: unit.x, y: unit.y });
    refreshUnitArtifactPassives(game, unit);
    expect(unitAbilityValueNow(game, unit, 'airborne')).toBe(1);
    expect(neighborsFor(unit, game).some(pos => pos.x === unit.x + 1 && pos.y === unit.y + 1)).toBe(true);
    game.turnNumber += 2;
    refreshUnitArtifactPassives(game, unit);
    expect(unitAbilityValueNow(game, unit, 'airborne')).toBe(0);
  });

  it('retains Charge granted by a spell on a silenced minion', async () => {
    const game = setup();
    const unit = addUnit(game, 'New Recruit', 1, { summonedThisTurn: true });
    silence(game);
    await runSpell(game, 1, { name: 'Charge!', spellCode: 'CHARGE' }, { kind: 'click', x: unit.x, y: unit.y });
    refreshUnitArtifactPassives(game, unit);
    expect(unitAbilityValueNow(game, unit, 'charge')).toBe(1);
    expect(unit.summonedThisTurn).toBe(false);
  });

  it('suppresses an entering minion\'s own Genesis while retaining external grants', () => {
    const game = setup();
    silence(game);
    const unit = addUnit(game, 'Deep-Sea Mermaids');
    const card = (unit as any)._srcCard as Extract<Card, { kind: 'Unit' }>;
    game.decks[1].spellbook.push({ id: 'spell', kind: 'Spell', name: 'Blink', element: 'Air', cost: 1, threshold: {} });
    handleUnitSummoned(game, 1, unit, card);
    expect(game.handSpells[1]).toHaveLength(0);
    expect(game.decks[1].spellbook).toHaveLength(1);
  });

  it('retains equipment movement, Voidwalk and Ranged while suppressing printed Ranged', () => {
    const game = setup();
    const unit = addUnit(game, 'Printed Archer', 1, { ranged: 2 });
    silence(game);
    expect(effectiveRanged(game, unit)).toBe(0);
    equip(game, unit, 'Fail-not Bow');
    equip(game, unit, 'Wings of Invention');
    equip(game, unit, 'All-terrain Vestments');
    expect(effectiveRanged(game, unit)).toBe(3);
    expect(unitAbilityValueNow(game, unit, 'movementPlus')).toBe(1);
    expect(unitAbilityValueNow(game, unit, 'voidwalk')).toBe(1);
    expect(unitAbilityValueNow(game, unit, 'submerge')).toBe(1);
  });

  it('does not acquire Stealth, Ward or Lance on a silenced entry or retroactively after Silence ends', () => {
    const game = setup();
    silence(game);
    const unit = addUnit(game, 'Silenced Knight', 1, { stealth: true });
    const card = { id: 'card', kind: 'Unit', name: unit.name, element: 'Earth', cost: 1, threshold: {}, stealth: true, text: 'Stealth, Ward, Lance' } as Extract<Card, { kind: 'Unit' }>;
    resolveUnitEntryKeywordAbilities(game, unit, card);
    expect(unit.stealth).toBe(false);
    expect((unit as any)._ward).toBeUndefined();
    expect(game.artifacts).toHaveLength(0);
    game.auras = [];
    refreshUnitArtifactPassives(game, unit);
    expect(unit.stealth).toBe(false);
    expect((unit as any)._ward).toBeUndefined();
    expect(game.artifacts).toHaveLength(0);
  });

  it('retains existing Stealth/Ward marks and a carried Lance after becoming silenced', () => {
    const game = setup();
    const unit = addUnit(game, 'Warded Knight');
    const card = { id: 'card', kind: 'Unit', name: unit.name, element: 'Earth', cost: 1, threshold: {}, text: 'Stealth, Ward, Lance' } as Extract<Card, { kind: 'Unit' }>;
    resolveUnitEntryKeywordAbilities(game, unit, card);
    silence(game);
    refreshUnitArtifactPassives(game, unit);
    expect(unit.stealth).toBe(true);
    expect((unit as any)._ward).toBe(1);
    expect(game.artifacts).toHaveLength(1);
    expect(game.artifacts[0].carriedBy).toBe(unit.id);
    resolveUnitEntryKeywordAbilities(game, unit, card);
    expect(game.artifacts).toHaveLength(1);
  });

  it('silences printed Flooded while keeping externally flooded sites and Water affinity wet', () => {
    const game = setup();
    game.auras.push({ id: 'rain', kind: 'Aura', name: 'Acid Rain', player: 2, cost: 0, threshold: {}, element: 'Air', shape: '2x2', anchor: { x: 1, y: 1 }, effect: { silenceSitesArtifacts: true } });
    const site = game.board[1][2].site!;
    site.name = 'Mismanaged Mortuary';
    site.isWater = true;
    expect(isSiteWater(game, site, 2, 1)).toBe(false);
    site.floodedByPid = 1;
    expect(isSiteWater(game, site, 2, 1)).toBe(true);
    site.floodedByPid = null;
    site.elements = ['Water'];
    expect(isSiteWater(game, site, 2, 1)).toBe(true);
  });
});

describe('Lance strike timing', () => {
  it('adds one damage per Lance, breaks all Lances and does not strike again normally', () => {
    const game = setup();
    const attacker = addUnit(game, 'Attacker');
    const defender = addUnit(game, 'Defender', 2, { atk: 0 });
    gainLanceToken(game, attacker);
    gainLanceToken(game, attacker);
    silence(game);
    fight(game, attacker, [defender], true);
    expect(defender.damage).toBe(4);
    expect(game.artifacts).toHaveLength(0);
    expect(attacker.carrying).toHaveLength(0);
  });

  it('also gives a defending bearer one first strike and consumes its Lances', () => {
    const game = setup();
    const attacker = addUnit(game, 'Attacker', 1, { atk: 1 });
    const defender = addUnit(game, 'Defender', 2);
    gainLanceToken(game, defender);
    gainLanceToken(game, defender);
    fight(game, attacker, [defender], true);
    expect(attacker.damage).toBe(4);
    expect(defender.damage).toBe(1);
    expect(game.artifacts).toHaveLength(0);
  });
});

describe('Protected from site abilities', () => {
  it('protects a Key bearer under Silence without consuming its Ward, but permits ordinary unit damage', () => {
    const game = setup();
    const bearer = addUnit(game, 'Key Bearer');
    equip(game, bearer, 'Key to the City');
    (bearer as any)._ward = 1;
    silence(game);
    damageUnit(game, bearer, 3, { sourceSite: game.board[1][1].site! });
    expect(bearer.damage).toBe(0);
    expect((bearer as any)._ward).toBe(1);
    damageUnit(game, bearer, 1, { sourceUnit: game.avatars[2], isRangedStrike: false });
    expect((bearer as any)._ward).toBeUndefined();
    damageUnit(game, bearer, 1, { sourceUnit: game.avatars[2], isRangedStrike: false });
    expect(bearer.damage).toBe(1);
  });

  it('removes Yog-Sothoth\'s printed protection under Silence', () => {
    const game = setup();
    const yog = addUnit(game, 'Yog-Sothoth');
    (yog as any)._ignoreSiteAbilities = true;
    damageUnit(game, yog, 3, { sourceSite: game.board[1][1].site! });
    expect(yog.damage).toBe(0);
    silence(game);
    damageUnit(game, yog, 3, { sourceSite: game.board[1][1].site! });
    expect(yog.damage).toBe(3);
  });

  it('makes a site projectile pass a protected bearer and hit the next unit', async () => {
    const game = setup();
    const protectedUnit = addUnit(game, 'Protected');
    equip(game, protectedUnit, 'Key to the City');
    const victim = addUnit(game, 'Victim', 2, { x: 3 });
    const sourceSite = game.board[1][1].site!;
    await shootCustomProjectile(game, { x: 1, y: 1, region: 'surface' }, 'E', 1, 'Site projectile', { sourceSite });
    expect(protectedUnit.damage).toBe(0);
    expect(victim.damage).toBe(1);
  });

  it('resolves Desert damage against unprotected minions at the chosen site', () => {
    const game = setup();
    (game as any)._cpuPlayerIds = [2];
    const protectedUnit = addUnit(game, 'Protected');
    equip(game, protectedUnit, 'Key to the City');
    const victim = addUnit(game, 'Victim');
    game.board[1][1].site = null;
    forcePlaceSite(game, 2, 1, 1, { id: 'red-desert', kind: 'Site', name: 'Red Desert', elements: ['Fire'], text: 'Genesis → Deal 1 damage to minions at a nearby site.' });
    expect(protectedUnit.damage).toBe(0);
    expect(victim.damage).toBe(1);
    expect(game.log.some(line => line.startsWith('Red Desert — 1 minion(s) take 1'))).toBe(true);
  });
});
