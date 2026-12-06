import { describe, expect, it } from 'vitest';
import previews from './data/newCards.preview.json';
import { getSpellAbility } from './abilities/spells';
import {
  damageUnit, encaseWithFrostMage, expireFrostMageIce, fireballProjectile,
  isMinionDisabledHere, mapRowToCard, previewRowWithDiagram, resolveFireballExplosion, resolveShatter,
  startGameForTest, type Artifact, type Card, type Game, type Token,
} from './App';
import { trapCost } from './rules/traps';

const avatar = (id: string, name = 'Sorcerer'): Extract<Card, { kind: 'Avatar' }> => ({
  id, kind: 'Avatar', name, element: 'Air', power: 1, life: 20,
  code: name === 'Frost Mage' ? 'FROST_MAGE' : 'SORCERER',
});
const setup = (name = 'Frost Mage'): Game => {
  const g = startGameForTest({
    avatars: { 1: { card: avatar('a1', name) }, 2: { card: avatar('a2') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  g.turn = 1; g.phase = 'Main'; g.firstTurnSiteLock[1] = false;
  (g as any)._cpuPlayerIds = [1, 2];
  (g as any)._lastCasterId = 'AVATAR';
  for (const [i, element] of ['Air', 'Air', 'Water', 'Water'].entries()) {
    g.board[2][i].site = { id: `mana-${i}`, type: 'Site', name: `Source ${i}`, controller: 1, elements: [element as any], isWater: element === 'Water' };
  }
  return g;
};
const minion = (g: Game, id: string, x = 2, y = 2, power = 8, patch: Partial<Token> = {}): Token => {
  const u: Token = { id, name: id, kind: 'Token', player: 2, element: 'Earth', x, y, region: 'surface', power, damage: 0, carrying: [], tapped: false, ...patch };
  g.board[y][x].units.push(u);
  return u;
};

describe('complete preview card catalog integration', () => {
  it('maps every fully revealed card to a playable card with correct art, set and valid primary color', () => {
    for (const entry of previews.cards) {
      const card = mapRowToCard(entry.definition as any)!;
      expect(card, entry.definition.name).not.toBeNull();
      expect(card.name).toBe(entry.definition.name);
      if (entry.definition.imagePath) expect(card.image).toContain(entry.definition.imagePath);
      expect(card.setName).toBe('Frost Mage vs. Lavamancer');
      if (card.kind !== 'Site') expect(['Air', 'Earth', 'Fire', 'Water']).toContain(card.element);
      if (card.kind === 'Spell') expect(getSpellAbility(card.spellCode!)).toBeDefined();
    }
  });

  it('preserves the historical October preview snapshot independently of the released catalog', () => {
    expect(previews.cards.filter(entry => trapCost(entry.definition.rulesText) != null)).toHaveLength(9);
    expect(previews.announcedOnly).toHaveLength(42);
    expect(previews.cards.some(entry => entry.definition.name === 'Avalanche')).toBe(false);
    expect(previews.revealedPendingImplementation.map(entry => entry.name)).toEqual(['Avalanche']);
    expect(previews.cards.map(entry => entry.definition.name)).not.toContain(previews.announcedOnly[0].name);
  });

  it('keeps graphical damage patterns readable in the missing-art fallback text', () => {
    const dyrodor = previewRowWithDiagram(previews.cards.find(entry => entry.definition.name === 'Southpaw Dyrodor')!);
    expect(dyrodor.rulesText).toContain('[3 | 2 | 1]');
    expect(dyrodor.rulesText).toContain('[4 | source | ·]');
    const fireball = previewRowWithDiagram(previews.reprints.find(entry => entry.definition.name === 'Fireball')!);
    expect(fireball.rulesText).toContain('[2 | 4 | 2]');
  });

  it('uses the revised Polar Bears cost/power and preserves both elements of mixed spell thresholds', () => {
    const bears = mapRowToCard(previews.reprints.find(entry => entry.definition.name === 'Polar Bears')!.definition as any) as Extract<Card, { kind: 'Unit' }>;
    expect(bears.cost).toBe(3); expect(bears.power).toBe(3);
    const frostbolt = mapRowToCard(previews.cards.find(entry => entry.definition.name === 'Frostbolt')!.definition as any) as Extract<Card, { kind: 'Spell' }>;
    expect(frostbolt.threshold).toEqual({ Air: 1, Water: 1 });
  });
});

describe('Frost Mage and Shatter', () => {
  it('encases once per own turn for two mana without a tap cost, including while already tapped', () => {
    const g = setup(); const u = minion(g, 'victim');
    g.avatars[1].tapped = true;
    expect(encaseWithFrostMage(g, 1, u.id)).toBe(true);
    expect(isMinionDisabledHere(g, u)).toBe(true);
    expect((g as any)._manaTally.spent[1]).toBe(2);
    expect(g.avatars[1].tapped).toBe(true);
    damageUnit(g, u, 50, { isDamage: true });
    expect(u.damage).toBe(0);
    expect(encaseWithFrostMage(g, 1, u.id)).toBe(false);
  });

  it('requires both affinities, a nearby legal minion, and the controller main phase', () => {
    const g = setup(); const u = minion(g, 'victim');
    g.turn = 2; expect(encaseWithFrostMage(g, 1, u.id)).toBe(false);
    g.turn = 1; g.board[2][0].site!.elements = ['Water'];
    expect(encaseWithFrostMage(g, 1, u.id)).toBe(false);
    expect((g as any)._manaTally?.spent[1] ?? 0).toBe(0);
    g.board[2][0].site!.elements = ['Air'];
    const distant = minion(g, 'distant', 0, 0);
    expect(encaseWithFrostMage(g, 1, distant.id)).toBe(false);
    expect(encaseWithFrostMage(g, 1, g.avatars[2].id)).toBe(false);
  });

  it('removes marks when disabling and expires only at the Frost Mage controller next turn', () => {
    const g = setup(); const u = minion(g, 'ally', 2, 2, 8, { player: 1, stealth: true });
    (u as any)._ward = 1;
    expect(encaseWithFrostMage(g, 1, u.id)).toBe(true);
    expect(u.stealth).toBe(false); expect((u as any)._ward).toBeUndefined();
    expireFrostMageIce(g, 2); expect(isMinionDisabledHere(g, u)).toBe(true);
    expireFrostMageIce(g, 1); expect(isMinionDisabledHere(g, u)).toBe(false);
    expect(u.stealth).toBe(false);
    damageUnit(g, u, 1); expect(u.damage).toBe(1);
  });

  it('Shatter destroys an encased minion directly despite its damage immunity', async () => {
    const g = setup(); const u = minion(g, 'victim');
    encaseWithFrostMage(g, 1, u.id);
    expect(await resolveShatter(g, 1, 2, 2, u.id)).toBe(true);
    expect(g.board[2][2].units.some(unit => unit.id === u.id)).toBe(false);
  });

  it('can legally select an enemy Warded minion, spending the activation to break Ward instead', () => {
    const g = setup(); const u = minion(g, 'warded');
    (u as any)._ward = 1;
    expect(encaseWithFrostMage(g, 1, u.id)).toBe(true);
    expect((g as any)._manaTally.spent[1]).toBe(2);
    expect((u as any)._ward).toBeUndefined();
    expect(isMinionDisabledHere(g, u)).toBe(false);
    damageUnit(g, u, 1); expect(u.damage).toBe(1);
  });

  it('does not remove marks from a minion that cannot be disabled, but still grants the separate damage protection', () => {
    const g = setup(); const u = minion(g, 'immune', 2, 2, 8, { player: 1, stealth: true });
    (u as any)._ignoreDisable = true; (u as any)._ward = 1;
    expect(encaseWithFrostMage(g, 1, u.id)).toBe(true);
    expect(isMinionDisabledHere(g, u)).toBe(false);
    expect(u.stealth).toBe(true); expect((u as any)._ward).toBe(1);
    damageUnit(g, u, 4); expect(u.damage).toBe(0);
  });

  it('cannot disable Monks of Kobalsa, but still protects them from damage', () => {
    const g = setup(); const u = minion(g, 'monks', 2, 2, 8, { name: 'Monks of Kobalsa' });
    expect(encaseWithFrostMage(g, 1, u.id)).toBe(true);
    expect((g as any)._manaTally.spent[1]).toBe(2);
    expect(isMinionDisabledHere(g, u)).toBe(false);
    damageUnit(g, u, 1); expect(u.damage).toBe(0);
  });

  it('Shatter supports nearby artifacts and rejects active minions or distant targets', async () => {
    const g = setup(); const u = minion(g, 'active');
    expect(await resolveShatter(g, 1, 2, 2, u.id)).toBe(false);
    const artifact: Artifact = { id: 'artifact', kind: 'Artifact', name: 'Test Artifact', owner: 2, player: 2, carriedBy: null, x: 2, y: 2, region: 'surface' };
    g.artifacts.push(artifact); g.board[2][2].artifacts.push(artifact);
    expect(await resolveShatter(g, 1, 2, 2, artifact.id)).toBe(true);
    expect(g.artifacts.some(entry => entry.id === artifact.id)).toBe(false);
    expect(await resolveShatter(g, 1, 0, 0, u.id)).toBe(false);
  });

  it('Shatter cannot target an artifact concealed by an enemy Stealthed bearer', async () => {
    const g = setup(); const bearer = minion(g, 'bearer', 2, 2, 8, { stealth: true });
    const artifact: Artifact = { id: 'hidden-art', kind: 'Artifact', name: 'Hidden Artifact', owner: 2, player: 2, carriedBy: bearer.id, x: 2, y: 2, region: 'surface' };
    bearer.carrying.push(artifact.id); g.artifacts.push(artifact);
    expect(await resolveShatter(g, 1, 2, 2, artifact.id)).toBe(false);
    expect(g.artifacts).toContain(artifact);
    bearer.stealth = false;
    expect(await resolveShatter(g, 1, 2, 2, artifact.id)).toBe(true);
  });
});

describe('updated Fireball damage grid', () => {
  it('deals four to every unit at impact and two at orthogonal locations, never diagonals or other regions', () => {
    const g = setup();
    const center = minion(g, 'center', 2, 2), otherCenter = minion(g, 'otherCenter', 2, 2);
    const north = minion(g, 'north', 2, 1), diagonal = minion(g, 'diagonal', 1, 1);
    const below = minion(g, 'below', 2, 2, 8, { region: 'underwater' });
    resolveFireballExplosion(g, 2, 2, 'surface');
    expect(center.damage).toBe(4); expect(otherCenter.damage).toBe(4); expect(north.damage).toBe(2);
    expect(diagonal.damage).toBe(0); expect(below.damage).toBe(0);
  });

  it('explodes on a Warded hit, consuming its Ward but still affecting other units', async () => {
    const g = setup(); const warded = minion(g, 'warded', 2, 2), other = minion(g, 'other', 1, 2);
    (warded as any)._ward = 1;
    await fireballProjectile(g, 1, { x: 2, y: 3, region: 'surface' }, 'N');
    expect(warded.damage).toBe(0); expect((warded as any)._ward).toBeUndefined();
    expect(other.damage).toBe(2);
  });

  it('counts oversized units separately at each damaged location', () => {
    const g = setup(); const u = minion(g, 'large', 2, 2, 20);
    (u as any)._multiTileLocations = [{ x: 2, y: 2, region: 'surface' }, { x: 3, y: 2, region: 'surface' }];
    g.board[2][3].units.push(u);
    resolveFireballExplosion(g, 2, 2, 'surface'); expect(u.damage).toBe(6);
  });

  it('hits an enemy at the shooting location before advancing, ignoring origin allies only for the projectile', async () => {
    const g = setup(); const source = g.avatars[1];
    const enemy = minion(g, 'origin-enemy', source.x, source.y);
    const next = minion(g, 'next', source.x, source.y - 1);
    await fireballProjectile(g, 1, { x: source.x, y: source.y, region: 'surface' }, 'N');
    expect(enemy.damage).toBe(4);
    expect(source.life).toBe(16); // The explosion itself does not ignore allies.
    expect(next.damage).toBe(2);
  });
});
