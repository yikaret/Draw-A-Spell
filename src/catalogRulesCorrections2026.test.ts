import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  damageUnit, dodgeRollDestinations, homecomingActiveAt, mapRowToCard, maybeOfferDodgeRoll,
  normalizePoolRows, refreshDeckCardForPlay, resolvePendingPlayOnCell, resolveDispelAt, returnUnitToOwnerHand, startGameForTest,
  destroyArtifact, gainLanceToken, restoreArtifactFromCemetery, spellLocationWithinSteps,
  strikeDamagePlus, unitThresholdHPPlus, withLiveGameProviderForTest, type Card, type Game, type Token,
} from './App';
import { extractAuraSourceCard, releaseAuraSourceCard, trackAuraSourceCard } from './aura.helpers';
import { getSpellAbility, runSpell } from './abilities/spells';
import { printedKeywordFlags } from './cards/printedKeywords';

const rows = normalizePoolRows(JSON.parse(readFileSync(new URL('../public/cards.sorcery.pool.json', import.meta.url), 'utf8')));
type Aura = Game['auras'][number];
const card = (name: string) => mapRowToCard(rows.find(row => row.name === name)!)!;
function setup(): Game {
  const av = (id: string): Extract<Card, { kind: 'Avatar' }> => ({ id, kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', element: 'Air', life: 20, power: 1 });
  const g = startGameForTest({ avatars: { 1: { card: av('a') }, 2: { card: av('b') } }, decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } } });
  g.turn = 1; g.phase = 'Main'; g.turnNumber = 1; g.firstTurnSiteLock = { 1: false, 2: false };
  (g as any)._cpuPlayerIds = [1, 2]; (g as any)._lastCasterId = 'AVATAR';
  for (let y = 0; y < g.height; y++) for (let x = 0; x < g.width; x++) g.board[y][x].site = { id: `s-${x}-${y}`, type: 'Site', name: 'Plain', controller: 1, elements: ['Earth'], isWater: false };
  return g;
}
function add(g: Game, name: string, x = 1, y = 1, changes: Partial<Token> = {}): Token {
  const source = card(name) as Extract<Card, { kind: 'Unit' }>;
  const token: Token = { ...source, id: `unit-${name}`, kind: 'Token', player: 1, x, y, region: 'surface', tapped: false, damage: 0, carrying: [], summonedThisTurn: false, ...changes };
  Object.assign(token, { _srcCard: source, _ownerPid: 1 }); g.board[y][x].units.push(token); return token;
}

describe('whole-catalog metadata and printed keyword corrections', () => {
  it('uses the actual Homecoming type and printed Bull Whip / Lure costs', () => {
    expect(card('Homecoming').kind).toBe('AuraCard');
    expect((card('Bull Whip') as any).cost).toBe(4);
    expect((card('Lure') as any).cost).toBe(1);
    expect(card('Frog')).toMatchObject({ power: 0, atk: 0, def: 0, cost: 0 });
  });
  it.each(['Highland Falconer', 'Mage Slayer', 'Rebecks', 'Ribble Boggart', 'Sir Balin', 'Gravedigger', 'Shackled Demon'])('does not acquire abilities merely mentioned by %s', name => {
    const c = card(name) as Extract<Card, { kind: 'Unit' }>;
    expect(c.airborne).toBe(false); expect(c.burrowing).toBe(false); expect(c.charge).toBe(false);
    expect(c.ranged).toBeUndefined(); expect(c.spellcaster).toBeFalsy();
  });
  it('parses real mixed keyword clauses, legacy UPDATED prefixes and qualified Spellcasters', () => {
    expect(printedKeywordFlags('UPDATED: Airborne, Movement +2, Fire Spellcaster\n\nGenesis → Draw.')).toEqual({ airborne: true, movementPlus: 2, spellcaster: true });
    expect(printedKeywordFlags("Stealth, Can't be disabled")).toEqual({ stealth: true });
    expect(printedKeywordFlags('Non-Ordinary Spellcaster')).toEqual({ spellcaster: true });
    expect(printedKeywordFlags('Air and Water Spellcaster')).toEqual({ spellcaster: true });
    expect(printedKeywordFlags('Ward, Airborne while Warded')).toEqual({ ward: true });
    expect(printedKeywordFlags('Nearby allies have Lethal.')).toEqual({});
  });
  it('repairs saved deck shapes and stale parsed flags without losing identity or printing', () => {
    const legacy = { ...card('Homecoming'), kind: 'Spell', spellCode: 'HOMECOMING' } as Card;
    expect(refreshDeckCardForPlay(legacy).kind).toBe('AuraCard'); expect(legacy.kind).toBe('Spell');
    const falconer = { ...card('Highland Falconer'), airborne: true } as Card;
    const repaired = refreshDeckCardForPlay(falconer) as Extract<Card, { kind: 'Unit' }>;
    expect(repaired.airborne).toBe(false); expect(repaired.id).toBe(falconer.id); expect(repaired.image).toBe(falconer.image);
    expect(repaired.setName).toBe(falconer.setName);
  });
  it('does not grant Spire Lich conditional range or spellcasting in its printed base', () => {
    const lich = card('Spire Lich') as Extract<Card, { kind: 'Unit' }>;
    expect(lich.ranged).toBeUndefined(); expect(lich.spellcaster).toBeFalsy();
    const g = setup(), unit = add(g, 'Spire Lich');
    const base = strikeDamagePlus(g, unit);
    g.board[1][1].site!.name = 'Lone Tower';
    expect(strikeDamagePlus(g, unit)).toBe(base + 2);
    (g as any)._tempSilencedUnits = { [unit.id]: 10 };
    expect(strikeDamagePlus(g, unit)).toBe(base);
  });
  it('gives Anui Undine power and survival strength for her actual connected water body', () => {
    const g = setup(), unit = add(g, 'Anui Undine');
    const base = strikeDamagePlus(g, unit);
    for (const [x, y] of [[1, 1], [2, 1], [2, 2], [4, 3]]) g.board[y][x].site!.isWater = true;
    expect(strikeDamagePlus(g, unit)).toBe(base + 3);
    expect(unitThresholdHPPlus(g, unit)).toBe((unit.def ?? unit.power ?? 1) + 3);
    (g as any)._tempSilencedUnits = { [unit.id]: 10 };
    expect(strikeDamagePlus(g, unit)).toBe(base);
  });
});

describe('aura card identity, lifetime and ownership', () => {
  it('keeps a cast Homecoming in the realm, covers its actual area, and removes its grant when dispelled', async () => {
    const g = setup(), source = card('Homecoming'); g.handSpells[1] = [source];
    (g as any)._pendingPlay = { pid: 1, source: 'hand', cardId: source.id };
    await resolvePendingPlayOnCell(g, 1, 1);
    const aura = g.auras.find(a => a.name === 'Homecoming')!;
    expect(aura).toBeDefined(); expect(g.handSpells[1]).toHaveLength(0);
    expect(g.cemetery[1]).toHaveLength(0);
    expect(homecomingActiveAt(g, 2, 2)).toBe(true); expect(homecomingActiveAt(g, 0, 0)).toBe(false);
    g.auras = []; releaseAuraSourceCard(g, aura); releaseAuraSourceCard(g, aura);
    expect(homecomingActiveAt(g, 2, 2)).toBe(false);
    expect(g.cemetery[1].map(c => c.id)).toEqual([source.id]);
  });
  it('respects Kor Crematory when an aura leaves the realm', () => {
    const g = setup(), source = card('Homecoming');
    const aura: Aura = { id: 'aura', kind: 'Aura', name: source.name, player: 1, cost: 3, threshold: {}, element: 'Earth', shape: '2x2', anchor: { x: 1, y: 1 } };
    trackAuraSourceCard(g, aura, 1, source);
    g.board[0][0].site = { id: 'crematory', type: 'Site', name: 'Kor Crematory', controller: 1, elements: ['Fire', 'Fire', 'Fire', 'Fire'], isWater: false };
    releaseAuraSourceCard(g, aura);
    expect(g.cemetery[1]).toHaveLength(0); expect(g.banished[1].map(c => c.id)).toContain(source.id);
    expect(extractAuraSourceCard(g, aura)).toBeNull();
  });
  it('resolves accented Sjaelström and old saved spell codes, banishing a nearby aura by its footprint, not its anchor', async () => {
    const g = setup(); const source = card('Sjaelström') as Extract<Card, { kind: 'Spell' }>;
    expect(source.spellCode).toBe('SJAELSTROM'); expect(getSpellAbility('SJAELSTR_M')).toBe(getSpellAbility('SJAELSTROM'));
    const av = g.avatars[1]; g.board[av.y][av.x].units = g.board[av.y][av.x].units.filter(u => u !== av);
    av.x = 2; av.y = 2; g.board[2][2].units.push(av);
    const aura: Aura = { id: 'nearby', kind: 'Aura', name: 'Homecoming', player: 2, cost: 3, threshold: {}, element: 'Earth', shape: '2x2', anchor: { x: 0, y: 0 } };
    const original = { ...card('Homecoming'), id: 'physical-aura' };
    g.auras.push(aura); trackAuraSourceCard(g, aura, 2, original);
    g.decks[1].spellbook = [card('Lightning Bolt')];
    expect(await runSpell(g, 1, { ...source, spellCode: 'SJAELSTR_M' }, { kind: 'immediate' })).toBe(true);
    expect(g.auras).toHaveLength(0); expect(g.banished[2].map(c => c.id)).toContain(original.id);
    expect(g.cemetery[2]).toHaveLength(0); expect(g.handSpells[1]).toHaveLength(1);
  });
  it('routes a stolen minion to its owner while its Deathrite draws for its last controller', () => {
    const g = setup(), unit = add(g, 'Kettletop Leprechaun', 1, 1, { player: 2 });
    g.decks[2].atlas = [{ id: 'drawn-site', kind: 'Site', name: 'Steppe', elements: ['Air'] }];
    damageUnit(g, unit, 100, { isDamage: true });
    expect(g.cemetery[1].some(c => c.name === unit.name)).toBe(true); expect(g.cemetery[2]).toHaveLength(0);
    expect(g.handAtlas[2].map(c => c.id)).toContain('drawn-site');
  });
  it('returns a stolen minion to its owner’s hand instead of its controller’s hand', () => {
    const g = setup(), unit = add(g, 'Bosk Troll', 1, 1, { player: 2 });
    expect(returnUnitToOwnerHand(g, unit)).toBe(true);
    expect(g.handSpells[1].some(c => c.name === unit.name)).toBe(true); expect(g.handSpells[2]).toHaveLength(0);
  });
});

describe('Dodge Roll reaction timing and legal movement', () => {
  it('allows only cardinal, same-region destinations even for Airborne and Voidwalk', () => {
    const g = setup(), unit = add(g, 'Phantom Steed', 2, 2, { airborne: true, voidwalk: true });
    g.board[2][3].site = null;
    const choices = dodgeRollDestinations(g, unit);
    expect(choices).toHaveLength(3);
    expect(choices.every(p => Math.abs(p.x - 2) + Math.abs(p.y - 2) === 1)).toBe(true);
    unit.immobile = true; expect(dodgeRollDestinations(g, unit)).toEqual([]);
  });
  it('casts a zero-cost reaction during an enemy turn and consumes the physical card once', async () => {
    const g = setup(), unit = add(g, 'Bosk Troll', 2, 2, { player: 2 });
    g.board[0][0].site!.controller = 2; g.board[0][0].site!.elements = ['Water', 'Water'];
    const source = card('Dodge Roll'); g.handSpells[2] = [source];
    expect(await withLiveGameProviderForTest(g, () => maybeOfferDodgeRoll(g, 2, unit))).toBe(true);
    expect([unit.x, unit.y]).not.toEqual([2, 2]); expect(g.handSpells[2]).toHaveLength(0);
    expect(g.cemetery[2].filter(c => c.id === source.id)).toHaveLength(1);
  });
  it('cannot spend retained mana on a taxed reaction during the opponent’s turn', async () => {
    const g = setup(), unit = add(g, 'Bosk Troll', 2, 2, { player: 2 });
    g.board[0][0].site!.controller = 2; g.board[0][0].site!.elements = ['Water', 'Water'];
    const source = card('Dodge Roll'); g.handSpells[2] = [source];
    g.artifacts.push({ id: 'bells', kind: 'Artifact', name: 'Maddening Bells', player: 1, owner: 1, x: g.avatars[2].x, y: g.avatars[2].y, region: 'surface', isMonument: true });
    expect(await maybeOfferDodgeRoll(g, 2, unit)).toBe(false); expect(g.handSpells[2]).toEqual([source]);
  });
});

describe('artifact departures and location-only dispelling', () => {
  function art(g: Game, name = 'Sword and Shield', x = 2, y = 2) {
    const source = card(name);
    const artifact: Game['artifacts'][number] = { id: `realm-${source.id}`, kind: 'Artifact', name, player: 1, owner: 1, x, y, region: 'surface', cost: (source as any).cost };
    Object.assign(artifact, { _srcCard: source }); g.artifacts.push(artifact); g.board[y][x].artifacts.push(artifact);
    return { artifact, source };
  }
  it('destroys an artifact into its owner’s cemetery exactly once with the original identity', () => {
    const g = setup(), { artifact, source } = art(g);
    expect(destroyArtifact(g, artifact)).toBe(true); expect(destroyArtifact(g, artifact)).toBe(false);
    expect(g.cemetery[1].map(c => c.id)).toEqual([source.id]); expect(g.artifacts).toHaveLength(0);
  });
  it('routes explicit banishment to banished rather than creating a cemetery copy', () => {
    const g = setup(), { artifact, source } = art(g);
    destroyArtifact(g, artifact, { destination: 'banished' });
    expect(g.cemetery[1]).toHaveLength(0); expect(g.banished[1].map(c => c.id)).toEqual([source.id]);
  });
  it('returns an artifact restored from an enemy cemetery to its original owner when destroyed', () => {
    const g = setup(), source = card('Sword and Shield');
    g.cemetery[2] = [source];
    const restored = restoreArtifactFromCemetery(g, 1, 2, source.id, 1, 1)!;
    expect(restored).toBeDefined(); expect(restored.owner).toBe(1);
    destroyArtifact(g, restored);
    expect(g.cemetery[1]).toHaveLength(0); expect(g.cemetery[2].map(c => c.id)).toEqual([source.id]);
  });
  it('does not turn a generated Lance token into a physical cemetery card', () => {
    const g = setup(), unit = add(g, 'Blue Knight');
    const token = gainLanceToken(g, unit);
    destroyArtifact(g, token);
    expect(g.cemetery[1]).toHaveLength(0);
    const printed = art(g, 'Lance');
    destroyArtifact(g, printed.artifact);
    expect(g.cemetery[1].map(c => c.id)).toEqual([printed.source.id]);
  });
  it('does not let a Replication token manufacture the original card in a cemetery', async () => {
    const g = setup(), av = g.avatars[1], original = art(g, 'Sword and Shield', av.x, av.y);
    original.artifact.carriedBy = av.id; av.carrying.push(original.artifact.id);
    expect(await runSpell(g, 1, { name: 'Replication' }, { kind: 'immediate' })).toBe(true);
    const replica = g.artifacts.find(a => a.id !== original.artifact.id)!;
    expect((replica as any)._tokenCard).toBe(true);
    destroyArtifact(g, replica);
    expect(g.cemetery[1]).toHaveLength(0); expect(g.artifacts).toContain(original.artifact);
    destroyArtifact(g, original.artifact);
    expect(g.cemetery[1].map(c => c.id)).toEqual([original.source.id]);
  });
  it('dispels only the chosen location, handles single-site auras, and uses normal artifact cleanup', () => {
    const g = setup(), av = g.avatars[1];
    const { source } = art(g, 'Sword and Shield', av.x, av.y - 1);
    const spared = art(g, 'Truesight Crossbow', av.x - 1, av.y - 1).artifact;
    const aura: Aura = { id: 'rite', kind: 'Aura', name: 'Rite of Eruption', player: 1, cost: 5, threshold: {}, element: 'Fire', shape: 'single', anchor: { x: av.x, y: av.y - 1 } };
    const auraCard = { ...card('Homecoming'), id: 'rite-card', name: aura.name };
    g.auras.push(aura); trackAuraSourceCard(g, aura, 1, auraCard);
    expect(resolveDispelAt(g, 1, av.x, av.y - 1)).toBe(true);
    expect(g.artifacts).toEqual([spared]); expect(g.auras).toHaveLength(0);
    expect(g.cemetery[1].map(c => c.id)).toEqual(expect.arrayContaining([source.id, auraCard.id]));
  });
  it('does not confuse Chebyshev range with two steps or cross a void gap', () => {
    const g = setup(), av = g.avatars[1];
    expect(spellLocationWithinSteps(g, av, av.x - 1, av.y - 1, 2)).toBe(true);
    expect(spellLocationWithinSteps(g, av, av.x - 2, av.y - 2, 2)).toBe(false);
    g.board[av.y - 1][av.x].site = null;
    expect(resolveDispelAt(g, 1, av.x, av.y - 2)).toBe(false);
  });
});
