import { describe, expect, it, vi } from 'vitest';
import {
  activateSouthpawDyrodor, applySimultaneousDamageAndDisable, castFrostbolt, damageUnit,
  fight, forcePlaceSite, gainLanceToken, grantUnitStealth, grantWard, isMinionDisabledHere, moveUnitTo,
  passPlugUnburrowPaths, resolveGroundSlam, southpawDamagePattern, startGameForTest,
  strikeSiteDirectly, triggerPassPlugSerpentEntry,
  type Card, type Game, type Token,
} from './App';

function setup(): Game {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({ id, kind: 'Avatar', name: 'Sorcerer', element: 'Earth', life: 20, power: 1, code: 'SORCERER' });
  const game = startGameForTest({ avatars: { 1: { card: avatar('a1') }, 2: { card: avatar('a2') } }, decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } } });
  game.turn = 1; game.turnNumber = 1; game.phase = 'Main';
  (game as any)._cpuPlayerIds = [1, 2];
  for (let y = 0; y < game.height; y++) for (let x = 0; x < game.width; x++) {
    game.board[y][x].site = { id: `s-${x}-${y}`, type: 'Site', name: 'Plain', controller: 1, elements: ['Earth'], isWater: false };
  }
  return game;
}

function unit(game: Game, name: string, x: number, y: number, changes: Partial<Token> = {}): Token {
  const result: Token = { id: `${name}-${game.board.flat().flatMap(cell => cell.units).length}`, kind: 'Token', name, element: 'Earth', player: 1, x, y, region: 'surface', power: 20, atk: 20, def: 20, damage: 0, tapped: false, summonedThisTurn: false, carrying: [], ...changes };
  (result as any)._srcCard = { id: `${result.id}-card`, kind: 'Unit', name, element: 'Earth', cost: 1, threshold: {}, power: result.power, atk: result.atk, def: result.def, text: '' };
  game.board[y][x].units.push(result);
  return result;
}

function hollow(game: Game, x = 1, y = 1): void {
  forcePlaceSite(game, 1, x, y, { id: 'hollow', kind: 'Site', name: 'Smoldering Hollow', elements: ['Fire'], rarity: 'Elite', text: 'Genesis → Damage dealt to nearby units is increased by 1 this turn.' });
}

describe('November Codex: damage modifiers and explicit strikes', () => {
  it('increases zero damage to one, but does not turn negative damage into damage', () => {
    const game = setup(); hollow(game);
    const target = unit(game, 'Target', 1, 1);
    const distant = unit(game, 'Distant', 4, 2);
    damageUnit(game, target, 0);
    damageUnit(game, target, -1);
    damageUnit(game, distant, 0);
    expect(target.damage).toBe(1);
    expect(distant.damage).toBe(0);
  });

  it('applies the modifier before redirecting outside the affected area', () => {
    const game = setup(); hollow(game);
    const target = unit(game, 'Target', 2, 1);
    const gawain = unit(game, 'Sir Gawain', 3, 1);
    damageUnit(game, target, 1);
    expect(target.damage).toBe(0);
    expect(gawain.damage).toBe(2);
  });

  it('does not add a modifier merely because the redirected recipient is nearby', () => {
    const game = setup(); hollow(game);
    const target = unit(game, 'Target', 3, 1);
    const gawain = unit(game, 'Sir Gawain', 2, 1);
    damageUnit(game, target, 1);
    expect(target.damage).toBe(0);
    expect(gawain.damage).toBe(1);
  });

  it('also dispatches a zero-power strike through damage modifiers', () => {
    const game = setup(); hollow(game);
    const frog = unit(game, 'Frog', 1, 1, { power: 0, atk: 0, def: 3 });
    const target = unit(game, 'Target', 1, 1, { player: 2, power: 0, atk: 0 });
    fight(game, frog, [target], true);
    expect(target.damage).toBe(1);
    expect(frog.damage).toBe(1);
  });

  it('increases each defender strike rather than adding once to a combined pool', () => {
    const game = setup(); hollow(game);
    const attacker = unit(game, 'Attacker', 1, 1, { power: 0, atk: 0 });
    const a = unit(game, 'Defender A', 1, 1, { player: 2, power: 0, atk: 0 });
    const b = unit(game, 'Defender B', 1, 1, { player: 2, power: 0, atk: 0 });
    fight(game, attacker, [a, b], true);
    expect(attacker.damage).toBe(2);
    expect(a.damage).toBe(1);
    expect(b.damage).toBe(1);
  });

  it('modifies a deliberate zero allocation to an actual defender, but does not strike a bystander', () => {
    const game = setup(); hollow(game);
    const attacker = unit(game, 'Attacker', 1, 1, { power: 4, atk: 4 });
    const a = unit(game, 'Assigned Four', 1, 1, { player: 2, power: 0, atk: 0 });
    const b = unit(game, 'Assigned Zero', 1, 1, { player: 2, power: 0, atk: 0 });
    const bystander = unit(game, 'Not In The Fight', 1, 1, { player: 2 });
    (game as any)._pendingStrikeAllocation = { attackerId: attacker.id, normal: { [a.id]: 4, [b.id]: 0 } };
    fight(game, attacker, [a, b], true);
    // The Codex says zero-allocated defenders are still struck. Hollow modifies
    // their incoming zero, not a nonexistent strike against unrelated units.
    expect(a.damage).toBe(5);
    expect(b.damage).toBe(1);
    expect(bystander.damage).toBe(0);
  });

  it('lets the normal strike hit every surviving defender, including one that already struck first', () => {
    const game = setup();
    const attacker = unit(game, 'Attacker', 1, 1, { power: 4, atk: 4 });
    const first = unit(game, 'First Striker', 1, 1, { player: 2, power: 1, atk: 1 });
    const normal = unit(game, 'Normal Defender', 1, 1, { player: 2, power: 1, atk: 1 });
    gainLanceToken(game, first);
    (game as any)._pendingStrikeAllocation = { attackerId: attacker.id, normal: { [first.id]: 3, [normal.id]: 1 } };
    fight(game, attacker, [first, normal], true);
    expect(first.damage).toBe(3);
    expect(normal.damage).toBe(1);
    // First Striker strikes for 1 + its Lance once; Normal Defender strikes once.
    expect(attacker.damage).toBe(3);
    expect(game.artifacts).toHaveLength(0);
  });

  it('does not let Ground Slam make a disabled ally strike or deal splash damage', async () => {
    const game = setup();
    const ally = unit(game, 'Disabled Striker', 1, 1);
    const victim = unit(game, 'Victim', 2, 1, { player: 2 });
    (ally as any)._frozenHorrorDisabledUntilPid = 1;
    expect(await strikeSiteDirectly(game, ally)).toBe(false);
    expect(await resolveGroundSlam(game, 1, ally.id)).toBe(false);
    expect(victim.damage).toBe(0);
    expect(game.avatars[1].life).toBe(20);
  });
});

describe('November Codex: simultaneous damage and disable', () => {
  it('Frostbolt disables the damaged minion before a printed Deathrite can trigger', async () => {
    const game = setup();
    game.decks[2].atlas.push({ id: 'undrawn', kind: 'Site', name: 'Plain', elements: ['Earth'] });
    const target = unit(game, 'Kettletop Leprechaun', 2, 2, { player: 2, power: 2, atk: 2, def: 2 });
    await castFrostbolt(game, 1, 'N', { x: 2, y: 3, region: 'surface' });
    expect(game.board[2][2].units).not.toContain(target);
    expect(game.handAtlas[2]).toHaveLength(0);
    expect(game.decks[2].atlas.map(card => card.id)).toEqual(['undrawn']);
    expect(game.cemetery[2].some(card => card.id === (target as any)._srcCard.id)).toBe(true);
  });

  it('still resolves that same Deathrite when ordinary damage destroys the minion', () => {
    const game = setup();
    game.decks[2].atlas.push({ id: 'drawn', kind: 'Site', name: 'Plain', elements: ['Earth'] });
    const target = unit(game, 'Kettletop Leprechaun', 2, 2, { player: 2, power: 2, atk: 2, def: 2 });
    damageUnit(game, target, 3);
    expect(game.handAtlas[2].map(card => card.id)).toContain('drawn');
  });

  it('preserves ongoing Shield Maidens damage reduction while applying the simultaneous disable', () => {
    const game = setup();
    const target = unit(game, 'Target', 2, 2, { player: 2 });
    const maidens = unit(game, 'Shield Maidens', 2, 2, { player: 2 });
    const count = applySimultaneousDamageAndDisable(game, [{ unit: target, amount: 3 }], [target, maidens, target], 1, 'Frost Breath');
    expect(target.damage).toBe(2);
    expect(count).toBe(2);
    expect(isMinionDisabledHere(game, maidens)).toBe(true);
  });

  it.each(['Monks of Kobalsa', 'Other Immutable Minion'])('cannot add Ward or Stealth to %s', name => {
    const game = setup();
    const target = unit(game, name, 1, 1);
    (target as any)._srcCard.text = "Can't be modified.";
    expect(grantWard(target)).toBe(0);
    grantUnitStealth(game, target);
    expect(target.stealth).not.toBe(true);
    const site = game.board[1][1].site!;
    site.name = 'Bedrock';
    expect(grantWard(site)).toBe(0);
  });

  it('does not suppress the normal Ward mark on a modifiable minion', () => {
    const game = setup();
    expect(grantWard(unit(game, 'Target', 1, 1))).toBe(1);
  });

  it("leaves Pilgrim's Shrine's Ward in place when an immutable minion departs", () => {
    const game = setup();
    const shrine = game.board[1][1].site!;
    shrine.name = "Pilgrim's Shrine";
    (shrine as any)._ward = 1;
    const monks = unit(game, 'Monks of Kobalsa', 1, 1);
    expect(moveUnitTo(game, monks, 2, 1, 'surface')).toBe(true);
    expect((monks as any)._ward).toBeUndefined();
    expect((shrine as any)._ward).toBe(1);
    const ordinary = unit(game, 'Ordinary Minion', 1, 1);
    expect(moveUnitTo(game, ordinary, 2, 1, 'surface')).toBe(true);
    expect((ordinary as any)._ward).toBe(1);
    expect((shrine as any)._ward).toBeUndefined();
  });
});

describe('November Codex: controller-relative Southpaw and Druid sites', () => {
  it('rotates the base Southpaw diagram for player 2, and refuses a mirrored activation without tapping', () => {
    const game = setup();
    const dyrodor = unit(game, 'Southpaw Dyrodor', 2, 2, { power: 4, atk: 4, def: 4 });
    expect(southpawDamagePattern(0, false, 2)).toEqual(expect.arrayContaining([{ dx: 1, dy: 0, damage: 4 }, { dx: 1, dy: 1, damage: 3 }]));
    expect(southpawDamagePattern(0, true, 1)).toEqual([]);
    expect(activateSouthpawDyrodor(game, dyrodor, 0, true)).toBe(false);
    expect(dyrodor.tapped).toBe(false);
  });

  it('does not grant the flipped Druid site ability to immutable Bedrock', () => {
    const game = setup();
    const druid = game.avatars[1];
    druid.name = 'Druid'; (druid as any)._flipped = true;
    const site = game.board[druid.y][druid.x - 1].site!;
    site.name = 'Bedrock'; (site as any).bedrock = true;
    const enemy = unit(game, 'Enemy', 0, 0, { player: 2 });
    expect(moveUnitTo(game, enemy, druid.x - 1, druid.y, 'surface')).toBe(true);
    expect(enemy.damage).toBe(0);
  });

  it('keeps the Druid-granted site ability when the modifiable site is silenced', () => {
    const game = setup();
    const druid = game.avatars[1];
    druid.name = 'Druid'; (druid as any)._flipped = true;
    (game as any)._leadworksSilence = [{ x: druid.x - 1, y: druid.y, expiresOnPid: 2 }];
    const enemy = unit(game, 'Enemy', 0, 0, { player: 2 });
    expect(moveUnitTo(game, enemy, druid.x - 1, druid.y, 'surface')).toBe(true);
    expect(enemy.damage).toBe(1);
  });
});

describe('November Codex: Pass-plug underground routes', () => {
  it('does not offer a water destination or teleport across blocked underground routes', async () => {
    const game = setup();
    (game as any)._cpuPlayerIds = [];
    const serpent = unit(game, 'Pass-plug Serpent', 2, 2, { burrowing: true, region: 'underground' });
    const enemy = unit(game, 'Enemy', 3, 1, { player: 2 });
    game.board[1][3].site!.isWater = true;
    const confirm = vi.fn(async () => true);
    await triggerPassPlugSerpentEntry(game, enemy, confirm);
    expect(confirm).not.toHaveBeenCalled();
    game.board[1][3].site!.isWater = false;
    for (const [x, y] of [[1, 2], [3, 2], [2, 1], [2, 3]]) game.board[y][x].site = null;
    expect(passPlugUnburrowPaths(game, serpent, 3, 1)).toEqual([]);
    await triggerPassPlugSerpentEntry(game, enemy, confirm);
    expect(confirm).not.toHaveBeenCalled();
    expect(serpent.region).toBe('underground');
  });

  it('offers tied shortest routes and actually follows the chosen land route before surfacing', async () => {
    const game = setup();
    (game as any)._cpuPlayerIds = [];
    const serpent = unit(game, 'Pass-plug Serpent', 2, 2, { burrowing: true, region: 'underground' });
    const enemy = unit(game, 'Enemy', 3, 1, { player: 2 });
    const routes = passPlugUnburrowPaths(game, serpent, 3, 1);
    expect(routes).toHaveLength(2);
    const intermediate = routes[0][1];
    game.board[intermediate.y][intermediate.x].site!.controller = 2;
    // A real intermediate entry effect proves this is movement, not teleporting
    // directly to the destination and merely offering a cosmetic route choice.
    const druid = game.avatars[2];
    druid.name = 'Druid'; druid.x = intermediate.x; druid.y = intermediate.y;
    (druid as any)._flipped = true;
    const choose = vi.fn(async () => 0);
    await triggerPassPlugSerpentEntry(game, enemy, async () => true, choose as any);
    expect(choose).toHaveBeenCalledOnce();
    expect({ x: serpent.x, y: serpent.y, region: serpent.region }).toEqual({ x: 3, y: 1, region: 'surface' });
    expect(serpent.damage).toBe(1);
  });

  it('revalidates a chosen underground route before moving', async () => {
    const game = setup();
    (game as any)._cpuPlayerIds = [];
    const serpent = unit(game, 'Pass-plug Serpent', 2, 2, { burrowing: true, region: 'underground' });
    const enemy = unit(game, 'Enemy', 3, 1, { player: 2 });
    const route = passPlugUnburrowPaths(game, serpent, 3, 1)[0];
    await triggerPassPlugSerpentEntry(game, enemy, async () => true, (async () => {
      game.board[route[1].y][route[1].x].site = null;
      return 0;
    }) as any);
    expect({ x: serpent.x, y: serpent.y, region: serpent.region }).toEqual({ x: 2, y: 2, region: 'underground' });
  });
  it('cancels unburrowing if the destination is no longer allied after choosing a route', async () => {
    const game = setup();
    (game as any)._cpuPlayerIds = [];
    const serpent = unit(game, 'Pass-plug Serpent', 2, 2, { burrowing: true, region: 'underground' });
    const enemy = unit(game, 'Enemy', 3, 1, { player: 2 });
    await triggerPassPlugSerpentEntry(game, enemy, async () => true, (async () => {
      game.board[1][3].site!.controller = 2;
      return 0;
    }) as any);
    expect({ x: serpent.x, y: serpent.y, region: serpent.region }).toEqual({ x: 2, y: 2, region: 'underground' });
  });
});
