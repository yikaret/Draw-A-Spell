import { describe, expect, it } from 'vitest';
import {
  damageUnit,
  forcePlaceSite,
  resolveGroundSlam,
  runPlacedSiteGenesisForTest,
  startGameForTest,
  strikeSiteDirectly,
  type Artifact,
  type Card,
  type Game,
  type PlayerId,
  type Region,
  type Token,
} from './App';
import { runSpell } from './abilities/spells';

function setup(): Game {
  const game = startGameForTest({
    avatars: {
      1: { card: { id: 'a1', kind: 'Avatar', name: 'Sorcerer', element: 'Earth', power: 1, life: 20, code: 'SORCERER' } },
      2: { card: { id: 'a2', kind: 'Avatar', name: 'Sorcerer', element: 'Fire', power: 1, life: 20, code: 'SORCERER' } },
    },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  game.turnNumber = 1;
  game.phase = 'Main';
  (game as any)._cpuPlayerIds = [1, 2];
  for (let y = 0; y < game.height; y++) for (let x = 0; x < game.width; x++) {
    game.board[y][x].site = {
      id: `s-${x}-${y}`, type: 'Site', name: 'Ordinary Site', controller: 1, elements: ['Earth'], isWater: false,
    };
  }
  return game;
}

function addUnit(game: Game, name: string, x: number, y: number, options: Partial<Token> = {}): Token {
  const unit: Token = {
    id: `${name}-${game.board.flat().flatMap(cell => cell.units).length}`, kind: 'Token', name, element: 'Earth',
    player: 1, x, y, region: 'surface', power: 20, damage: 0, tapped: false, summonedThisTurn: false,
    carrying: [], ...options,
  };
  game.board[y][x].units.push(unit);
  return unit;
}

const hollowCard = (id = 'hollow-card'): Extract<Card, { kind: 'Site' }> => ({
  id, kind: 'Site', name: 'Smoldering Hollow', elements: ['Fire'],
  text: 'Genesis → Damage dealt to nearby units is increased by 1 this turn.', rarity: 'Elite',
});

function hollow(game: Game, x = 2, y = 2, pid: PlayerId = 1): Extract<Card, { kind: 'Site' }> {
  const card = hollowCard(`hollow-${x}-${y}`);
  forcePlaceSite(game, pid, x, y, card);
  return card;
}

function equipKey(game: Game, unit: Token): void {
  const key: Artifact = {
    id: 'key', kind: 'Artifact', name: 'Key to the City', owner: unit.player, player: unit.player,
    x: unit.x, y: unit.y, region: unit.region, carriedBy: unit.id,
  };
  game.artifacts.push(key);
  unit.carrying.push(key.id);
}

describe('Ground Slam explicit site strike', () => {
  it('strikes the chosen ally site exactly once and deals simultaneous spell damage to other units at nearby sites', async () => {
    const game = setup();
    const ally = addUnit(game, 'Striker', 2, 2, { power: 3, tapped: true, summonedThisTurn: true });
    game.board[2][2].site!.controller = 2;
    const sameSite = addUnit(game, 'Same Site', 2, 2, { player: 2 });
    const diagonal = addUnit(game, 'Diagonal Ally', 1, 1);
    const underground = addUnit(game, 'Underground', 2, 1, { region: 'underground' });
    const distant = addUnit(game, 'Distant', 4, 2);
    game.board[2][3].site = null;
    const voidUnit = addUnit(game, 'Void Unit', 3, 2, { region: 'void', voidwalk: true });
    expect(await runSpell(game, 1, { name: 'Ground Slam' }, { kind: 'click', x: 2, y: 2 })).toBe(true);
    expect(game.avatars[2].life).toBe(17);
    expect(ally.damage).toBe(0);
    expect(ally.tapped).toBe(true);
    expect(ally.summonedThisTurn).toBe(true);
    expect(sameSite.damage).toBe(2);
    expect(diagonal.damage).toBe(2);
    for (const unit of [underground, distant, voidUnit]) expect(unit.damage).toBe(0);
    expect(game.log.filter(line => /Striker strikes Ordinary Site/.test(line))).toHaveLength(1);
  });

  it('allows an Avatar ally and preserves its action state', async () => {
    const game = setup();
    const avatar = game.avatars[1];
    avatar.tapped = true;
    avatar.power = 2;
    const victim = addUnit(game, 'Victim', avatar.x + 1, avatar.y, { player: 2 });
    expect(await runSpell(game, 1, { name: 'Ground Slam' }, { kind: 'click', x: avatar.x, y: avatar.y })).toBe(true);
    // Striking a friendly site causes that site's controller to lose life.
    expect(avatar.life).toBe(18);
    expect(avatar.tapped).toBe(true);
    expect(victim.damage).toBe(2);
  });

  it('counts a multi-location unit only once in the area damage', async () => {
    const game = setup();
    const ally = addUnit(game, 'Striker', 2, 2, { power: 1 });
    const multi = addUnit(game, 'Megamoeba', 1, 1);
    (multi as any)._multiTileLocations = [
      { x: 1, y: 1, region: 'surface' }, { x: 2, y: 1, region: 'surface' },
    ];
    game.board[1][2].units.push(multi);
    await resolveGroundSlam(game, 1, ally.id);
    expect(multi.damage).toBe(2);
  });

  it('resolves all splash damage together before Sir Gawain dies', async () => {
    const game = setup();
    const ally = addUnit(game, 'Striker', 2, 2, { power: 1 });
    const protectedUnit = addUnit(game, 'Protected Unit', 2, 1, { player: 2 });
    const gawain = addUnit(game, 'Sir Gawain', 3, 1, { player: 2, power: 3 });
    await resolveGroundSlam(game, 1, ally.id);
    expect(protectedUnit.damage).toBe(0);
    expect(game.board[1][3].units.some(unit => unit.id === gawain.id)).toBe(false);
  });

  it('respects Mortal Soil but does not treat the instructed strike as an attack', async () => {
    const game = setup();
    const ally = addUnit(game, 'Striker', 2, 2, { power: 3 });
    const site = game.board[2][2].site!;
    site.name = "Wizard's Den";
    site.controller = 2;
    (site as any)._wizardDenWatch = { triggered: false };
    game.handSpells[2].push({ id: 'retained', kind: 'Spell', name: 'Blink', element: 'Air', cost: 1, threshold: {} });
    game.cemetery[2].push({ id: 'buried', kind: 'Unit', name: 'Foot Soldier', element: 'Earth', cost: 1, threshold: {}, power: 1, spellcaster: undefined });
    game.auras.push({ id: 'soil', kind: 'Aura', name: 'Mortal Soil', player: 2, element: 'Earth', cost: 1, threshold: {}, shape: '2x2', anchor: { x: 1, y: 1 } });
    await resolveGroundSlam(game, 1, ally.id);
    expect(game.avatars[2].life).toBe(20);
    expect(game.cemetery[2]).toHaveLength(0);
    expect(game.handSpells[2].map(card => card.id)).toContain('retained');
    expect((site as any)._wizardDenWatch.triggered).toBe(false);
  });

  it('damages and shatters an active City of Glass once without consuming a Lance', async () => {
    const game = setup();
    const ally = addUnit(game, 'Striker', 2, 2, { power: 3 });
    const glass = game.board[2][2].site!;
    glass.name = 'City of Glass'; glass.controller = 2; glass.elements = [];
    (glass as any)._pos = { x: 2, y: 2 };
    (glass as any).text = '(A) — Provides (2) instead but is destroyed when damaged.';
    game.board[0][0].site!.controller = 2;
    game.board[0][0].site!.elements = ['Air'];
    const lance: Artifact = { id: 'lance', kind: 'Artifact', name: 'Lance', owner: 1, player: 1, x: 2, y: 2, region: 'surface', carriedBy: ally.id };
    game.artifacts.push(lance); ally.carrying.push(lance.id);
    await resolveGroundSlam(game, 1, ally.id);
    expect(game.avatars[2].life).toBe(17);
    expect(game.board[2][2].site).toMatchObject({ name: 'Rubble', rubble: true });
    expect(game.cemetery[2].map(card => card.name)).toContain('City of Glass');
    expect(game.artifacts).toContain(lance);
    expect(game.log.filter(line => line.includes('City of Glass shatters'))).toHaveLength(1);
  });

  it.each(['underground', 'underwater', 'void'] as Region[])('cannot make a unit in %s strike a surface site', async region => {
    const game = setup();
    const ally = addUnit(game, 'Below or Beyond', 2, 2, { region });
    expect(await strikeSiteDirectly(game, ally)).toBe(false);
    expect(await resolveGroundSlam(game, 1, ally.id)).toBe(false);
    expect(game.avatars[1].life).toBe(20);
  });
});

describe('Smoldering Hollow turn-long Genesis damage modifier', () => {
  it('adds one to damage near its original center and expires when the turn changes', () => {
    const game = setup();
    hollow(game);
    const near = addUnit(game, 'Near', 1, 1);
    const far = addUnit(game, 'Far', 4, 0);
    const below = addUnit(game, 'Below', 2, 2, { region: 'underground' });
    damageUnit(game, near, 1); damageUnit(game, far, 1); damageUnit(game, below, 1);
    expect(near.damage).toBe(2);
    expect(far.damage).toBe(1);
    expect(below.damage).toBe(1);
    game.turnNumber += 1;
    damageUnit(game, near, 1);
    expect(near.damage).toBe(3);
  });

  it('keeps the resolved Genesis area when its source leaves, and affects units entering later', () => {
    const game = setup();
    hollow(game);
    game.board[2][2].site = null;
    const newcomer = addUnit(game, 'Newcomer', 3, 1);
    damageUnit(game, newcomer, 1);
    expect(newcomer.damage).toBe(2);
  });

  it('does not duplicate a placement Genesis and does stack separate Hollows', () => {
    const game = setup();
    const card = hollow(game);
    expect(runPlacedSiteGenesisForTest(game, 1, 2, 2, card)).toBe(false);
    const victim = addUnit(game, 'Victim', 2, 1);
    damageUnit(game, victim, 1);
    expect(victim.damage).toBe(2);
    hollow(game, 1, 1);
    damageUnit(game, victim, 1);
    expect(victim.damage).toBe(5);
  });

  it('does not resolve Genesis while the entering site is silenced', () => {
    const game = setup();
    (game as any)._leadworksSilence = [{ x: 2, y: 2, expiresOnPid: 2 }];
    hollow(game);
    const victim = addUnit(game, 'Victim', 3, 1);
    damageUnit(game, victim, 1);
    expect(victim.damage).toBe(1);
  });

  it('lets site-protected units receive the underlying spell damage without the site-derived increase', async () => {
    const game = setup();
    hollow(game);
    const ally = addUnit(game, 'Striker', 2, 1, { power: 1 });
    const protectedUnit = addUnit(game, 'Protected', 3, 1, { player: 2 });
    equipKey(game, protectedUnit);
    await runSpell(game, 1, { name: 'Ground Slam' }, { kind: 'click', x: ally.x, y: ally.y });
    expect(protectedUnit.damage).toBe(2);
    // Site damage to a controller is life loss, not damage to that Avatar.
    expect(game.avatars[1].life).toBe(19);
    expect(game.avatars[2].life).toBe(18);
  });

  it('recounts the increase for Flaming Sword splash as a new damage event', () => {
    const game = setup();
    hollow(game);
    const attacker = addUnit(game, 'Sword Bearer', 2, 1, { player: 2, power: 1 });
    const primary = addUnit(game, 'Protected Primary', 2, 1);
    const secondary = addUnit(game, 'Secondary', 2, 1);
    equipKey(game, primary);
    const sword: Artifact = { id: 'sword', kind: 'Artifact', name: 'Flaming Sword', owner: 2, player: 2, x: 2, y: 1, region: 'surface', carriedBy: attacker.id };
    game.artifacts.push(sword); attacker.carrying.push(sword.id);
    damageUnit(game, primary, 1, { sourceUnit: attacker, isDamage: true, isRangedStrike: false });
    expect(primary.damage).toBe(1);
    expect(secondary.damage).toBe(2);
  });

  it('applies the increase only once to the actual Sir Gawain recipient', () => {
    const game = setup();
    hollow(game);
    const victim = addUnit(game, 'Victim', 2, 1);
    const gawain = addUnit(game, 'Sir Gawain', 3, 1);
    damageUnit(game, victim, 1);
    expect(victim.damage).toBe(0);
    expect(gawain.damage).toBe(2);
  });

  it('applies the increase only once after an Avatar redirects to Bruin', () => {
    const game = setup();
    const avatar = game.avatars[1];
    hollow(game, avatar.x, avatar.y);
    const bruin = addUnit(game, 'Bruin', avatar.x + 1, avatar.y);
    damageUnit(game, avatar, 1);
    expect(avatar.life).toBe(20);
    expect(bruin.damage).toBe(2);
  });

  it('also increases damage to a nearby Avatar itself, not site-strike life loss', () => {
    const game = setup();
    const avatar = game.avatars[1];
    hollow(game, avatar.x, avatar.y);
    damageUnit(game, avatar, 1);
    expect(avatar.life).toBe(18);
  });
});
