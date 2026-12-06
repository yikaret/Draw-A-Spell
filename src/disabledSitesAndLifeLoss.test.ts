import { describe, expect, it } from 'vitest';
import {
  applyFloodplainFlood, availableMana, endTurnForTest, forcePlaceSite, handleCardPlayed,
  isSiteWater, killUnitDirect, resolveRemainingMinionGenesis, resolveRemainingMinionsEndPhase,
  siteAbilitiesSuppressedAt, startGameForTest, threshold,
  type Artifact, type Card, type Game, type PlayerId, type Site, type Token,
} from './App';

const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
  id, kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', element: 'Earth', power: 1, life: 20,
});

function setup(): Game {
  const g = startGameForTest({
    avatars: { 1: { card: avatar('one') }, 2: { card: avatar('two') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  g.phase = 'Main';
  g.turn = 1;
  g.turnNumber = 3;
  g.firstTurnSiteLock = { 1: false, 2: false };
  return g;
}

function site(g: Game, x: number, y: number, name = 'Humble Village', changes: Partial<Site> = {}): Site {
  return g.board[y][x].site = { id: `${name}:${x}:${y}`, name, type: 'Site', controller: 1, isWater: false, elements: ['Earth'], ...changes };
}

function unit(g: Game, name: string, x: number, y: number, changes: Partial<Token> = {}): Token {
  const t: Token = {
    id: name, name, kind: 'Token', player: 1, element: 'Water', x, y, region: 'surface', tapped: false,
    carrying: [], summonedThisTurn: false, power: 5, damage: 0, ...changes,
  };
  g.board[y][x].units.push(t);
  return t;
}

function equipKey(g: Game, pid: PlayerId, bearer: typeof g.avatars[1] | Token = g.avatars[pid]): void {
  const key: Artifact = {
    id: 'key', kind: 'Artifact', name: 'Key to the City', owner: pid, player: pid,
    x: bearer.x, y: bearer.y, region: bearer.region, carriedBy: bearer.id,
  };
  bearer.carrying.push(key.id);
  g.artifacts.push(key);
}

const siteCard = (name: string, text: string): Extract<Card, { kind: 'Site' }> =>
  ({ id: name, kind: 'Site', name, text, elements: ['Earth'] });

describe('Disabled sites and granted Flooded', () => {
  it('shuts off both printed Water affinity and mana while the Legion remains in the realm', async () => {
    const g = setup();
    const pool = site(g, 2, 2, 'Pool', { elements: ['Water'], isWater: true });
    const legion = unit(g, 'Hibernal Legion', 2, 2);
    const diver = unit(g, 'Amphibious minion', 2, 2, { region: 'underwater', burrowing: true, submerge: true });
    expect(availableMana(g, 1)).toBe(1);
    expect(threshold(g, 1)).toEqual({ Water: 1 });
    await resolveRemainingMinionsEndPhase(g, 1);
    expect(siteAbilitiesSuppressedAt(g, 2, 2, pool)).toBe(true);
    expect(availableMana(g, 1)).toBe(0);
    expect(threshold(g, 1)).toEqual({});
    expect(isSiteWater(g, pool, 2, 2)).toBe(false);
    expect(diver.region).toBe('underground');
    killUnitDirect(g, legion);
    expect(availableMana(g, 1)).toBe(1);
    expect(threshold(g, 1)).toEqual({ Water: 1 });
    expect(diver.region).toBe('underwater');
  });

  it('makes Floodplain Water affinity belong to the affected site controller, with no duplicate Water', () => {
    const g = setup();
    site(g, 1, 1, 'Floodplain', { elements: ['Water'], isWater: true });
    const village = site(g, 2, 1, 'Humble Village', { controller: 2 });
    expect(threshold(g, 2)).toEqual({ Earth: 1 });
    expect(applyFloodplainFlood(g, 1, { x: 1, y: 1 }, { x: 2, y: 1 })).toBe(true);
    expect(isSiteWater(g, village, 2, 1)).toBe(true);
    expect(threshold(g, 1)).toEqual({ Water: 1 });
    expect(threshold(g, 2)).toEqual({ Earth: 1, Water: 1 });
    village.avatarFloodSources = { 'waveshaper:one': 1 };
    expect(threshold(g, 2)).toEqual({ Earth: 1, Water: 1 });
    delete village.avatarFloodSources;
    endTurnForTest(g);
    expect(isSiteWater(g, village, 2, 1)).toBe(false);
    expect(threshold(g, 2)).toEqual({ Earth: 1 });
  });

  it('suppresses Floodplain even when the grant comes after Hibernal Legion freezes the site', async () => {
    const g = setup();
    g.turn = 2;
    const blocked = site(g, 2, 1, 'Humble Village', { controller: 2 });
    const legion = unit(g, 'Hibernal Legion', 2, 1, { player: 2 });
    const source = site(g, 1, 1, 'Floodplain', { elements: ['Water'], isWater: true });
    await resolveRemainingMinionsEndPhase(g, 2);
    expect(availableMana(g, 2)).toBe(0);
    g.turn = 1;
    g.turnNumber++;
    expect(applyFloodplainFlood(g, 1, { x: 1, y: 1, id: source.id }, { x: 2, y: 1, id: blocked.id })).toBe(true);
    expect(isSiteWater(g, blocked, 2, 1)).toBe(false);
    expect(threshold(g, 2)).toEqual({});
    killUnitDirect(g, legion);
    expect(isSiteWater(g, blocked, 2, 1)).toBe(true);
    expect(threshold(g, 2)).toEqual({ Earth: 1, Water: 1 });
  });

  it('allows external Flooded through printed-only Silence and leaves base mana intact', () => {
    const g = setup();
    site(g, 1, 1, 'Floodplain', { elements: ['Water'], isWater: true });
    const village = site(g, 2, 1);
    const goliaths = unit(g, 'Full-tilt Goliaths', 3, 1);
    resolveRemainingMinionGenesis(g, goliaths);
    expect(siteAbilitiesSuppressedAt(g, 2, 1, village)).toBe(true);
    expect(applyFloodplainFlood(g, 1, { x: 1, y: 1 }, { x: 2, y: 1 })).toBe(true);
    expect(availableMana(g, 1)).toBe(2);
    expect(threshold(g, 1)).toEqual({ Earth: 1, Water: 2 });
  });
});

describe('Avatar protection from site life loss', () => {
  it.each(['avatar', 'minion', 'absent'] as const)('Poisoned Well with Key carried by %s', (carrier) => {
    const g = setup();
    site(g, 1, 1, 'Humble Village', { controller: 2 });
    if (carrier === 'avatar') equipKey(g, 2);
    if (carrier === 'minion') equipKey(g, 2, unit(g, 'Other bearer', 1, 1, { player: 2 }));
    forcePlaceSite(g, 1, 2, 1, siteCard('Poisoned Well', 'Genesis → Enemy Avatars lose 1 life for each nearby site they control.'));
    expect(g.avatars[2].life).toBe(carrier === 'avatar' ? 20 : 19);
    expect(g.log.some(line => /^Poisoned Well.*loses 1 life/.test(line))).toBe(carrier !== 'avatar');
  });

  it('also blocks Cursed Land and Mobbed Court, which cause life loss as site abilities', () => {
    const g = setup();
    equipKey(g, 1);
    site(g, 2, 2, 'Cursed Land', { controller: 2 });
    site(g, 3, 2, 'Mobbed Court', { controller: 2 });
    forcePlaceSite(g, 1, 2, 1, siteCard('New Land', ''));
    handleCardPlayed(g, 1, { id: 'elite', kind: 'Spell', name: 'An Elite Spell', element: 'Earth', threshold: {}, cost: 1, rarity: 'Elite' });
    expect(g.avatars[1].life).toBe(20);
    expect(g.log.some(line => /Cursed Land nearby saps|Mobbed Court exacts its price/.test(line))).toBe(false);
  });
});
