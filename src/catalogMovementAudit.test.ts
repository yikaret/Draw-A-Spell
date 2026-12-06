import { describe, expect, it } from 'vitest';
import {
  basicMovementPath, basicMovementStepCost, moveAlongBasicMovementPath, neighborsFor, pendingMoveOptionsFor,
  resolveMoveAndAttack, secondWindStepDestinations, startGameForTest, withCpuResolutionContext, type Artifact, type Card, type Game, type Token,
} from './App';

function setup(): Game {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({ id, kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', element: 'Earth', life: 20, power: 1 });
  const g = startGameForTest({ avatars: { 1: { card: avatar('a1') }, 2: { card: avatar('a2') } }, decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } } });
  g.turn = 1; g.turnNumber = 1; g.phase = 'Main'; (g as any)._cpuPlayerIds = [1, 2];
  for (const cell of g.board.flat()) { cell.site = null; cell.units = []; }
  for (const pid of [1, 2] as const) { const av = g.avatars[pid]; av.x = 4; av.y = pid === 1 ? 3 : 0; g.board[av.y][av.x].units.push(av); }
  return g;
}
function site(g: Game, x: number, y: number, water = false, name = 'Plain'): void {
  g.board[y][x].site = { id: `site-${x}-${y}`, type: 'Site', name, controller: 1, elements: water ? ['Water'] : ['Earth'], isWater: water };
}
function unit(g: Game, name: string, x: number, y: number, changes: Partial<Token> = {}): Token {
  const u: Token = { id: name, kind: 'Token', name, player: 1, element: 'Earth', x, y, region: 'surface', power: 8, atk: 8, def: 8, damage: 0, tapped: false, summonedThisTurn: false, carrying: [], ...changes };
  (u as any)._srcCard = { id: `${name}-card`, kind: 'Unit', name, cost: 1, element: 'Earth', threshold: {}, power: 8, subTypes: u.subTypes, text: '' };
  g.board[y][x].units.push(u); return u;
}
const destination = (x: number, y: number, region: Token['region'] = 'surface') => ({ x, y, region });
function pelleasBoard(): Game { const g = setup(); site(g, 0, 0, true); site(g, 1, 0, true); site(g, 2, 0); site(g, 0, 1); site(g, 2, 1, true); return g; }

describe('Sir Pelleas uses free adjacent water steps, not water teleports', () => {
  it('combines free depth/water steps followed by one ordinary land step', () => {
    const g = pelleasBoard(), u = unit(g, 'Sir Pelleas', 0, 0, { region: 'underwater', submerge: true });
    const reach = neighborsFor(u, g);
    expect(reach).toContainEqual(destination(2, 0));
    expect(reach).not.toContainEqual(destination(2, 1));
    expect(basicMovementPath(g, u, destination(2, 0))).toEqual([destination(0, 0, 'underwater'), destination(0, 0), destination(1, 0), destination(2, 0)]);
  });
  it('can spend its regular step before its free steps, but cannot spend another normal step afterward', () => {
    const g = pelleasBoard(), u = unit(g, 'Sir Pelleas', 0, 1, { submerge: true });
    const reach = neighborsFor(u, g);
    expect(reach).toContainEqual(destination(1, 0, 'underwater'));
    expect(reach).not.toContainEqual(destination(2, 0));
    expect(pendingMoveOptionsFor(g, u, 1)).toContainEqual(expect.objectContaining(destination(1, 0, 'underwater')));
  });
  it('loses printed free movement under Silence and cannot use it for a special step grant', () => {
    const g = pelleasBoard(), u = unit(g, 'Sir Pelleas', 0, 0, { submerge: true });
    expect(neighborsFor(u, g)).toContainEqual(destination(2, 0));
    (g as any)._tempSilencedUnits = { [u.id]: g.turnNumber + 1 };
    expect(neighborsFor(u, g)).not.toContainEqual(destination(2, 0));
    delete (g as any)._tempSilencedUnits;
    expect(secondWindStepDestinations(g, u)).not.toContainEqual(destination(1, 0, 'underwater'));
  });
  it.each([false, true])('walks the real route and triggers only active intermediate-site effects (silenced=%s)', async silenced => {
    const g = pelleasBoard(), u = unit(g, 'Sir Pelleas', 0, 0, { submerge: true });
    g.board[0][1].site!.name = 'Briar Patch'; g.board[0][1].site!.controller = 2;
    if (silenced) (g.board[0][1].site as any)._sinterfeeSilenced = true;
    await resolveMoveAndAttack(g, 1, u.id, destination(2, 0), { skipAttack: true });
    expect([u.x, u.y]).toEqual([2, 0]);
    expect(u.damage).toBe(silenced ? 0 : 2);
    expect(u.tapped).toBe(true);
  });
});

describe('Other Moves Freely conditions use the same weighted step graph', () => {
  it('does not give a vanilla Steppe any unprinted movement bonus', () => {
    const g = setup();
    for (let x = 0; x < 3; x++) site(g, x, 1, false, x === 0 ? 'Steppe' : 'Plain');
    const u = unit(g, 'Vanilla Walker', 0, 1);
    expect(neighborsFor(u, g)).toContainEqual(destination(1, 1));
    expect(neighborsFor(u, g)).not.toContainEqual(destination(2, 1));
    u.movementPlus = 1;
    expect(neighborsFor(u, g)).toContainEqual(destination(2, 1));
  });
  it('Outback Strider cannot teleport across a void gap or spend two normal edges through an occupied site', () => {
    const g = setup(); for (let x = 0; x < 5; x++) site(g, x, 1);
    const u = unit(g, 'Outback Strider', 0, 1);
    expect(neighborsFor(u, g)).toContainEqual(destination(4, 1));
    unit(g, 'Occupant', 2, 1, { region: 'underground', burrowing: true });
    expect(neighborsFor(u, g)).toContainEqual(destination(2, 1));
    expect(neighborsFor(u, g)).not.toContainEqual(destination(3, 1));
    g.board[1][2].site = null;
    expect(neighborsFor(u, g)).not.toContainEqual(destination(4, 1));
  });
  it('Outback Strider can spend one normal step to leave an occupied source, then continue freely', () => {
    const g = setup(); for (let x = 0; x < 5; x++) site(g, x, 1);
    const u = unit(g, 'Outback Strider', 0, 1); unit(g, 'Companion', 0, 1);
    expect(neighborsFor(u, g)).toContainEqual(destination(4, 1));
  });
  it('East-West Dragon combines free sideways steps and one normal diagonal/vertical step', () => {
    const g = setup(); for (let y = 0; y < 3; y++) for (let x = 0; x < 5; x++) site(g, x, y);
    const u = unit(g, 'East-West Dragon', 0, 2, { airborne: true });
    expect(neighborsFor(u, g)).toContainEqual(destination(4, 1));
    expect(neighborsFor(u, g)).not.toContainEqual(destination(4, 0));
    expect(basicMovementStepCost(g, u, destination(0, 2), destination(1, 1))).toBe(1);
    expect(basicMovementStepCost(g, u, destination(0, 2), destination(1, 2))).toBe(0);
  });
  it('free movement is still blocked by immobility, borders, and unoccupiable locations', () => {
    const g = setup(); for (let x = 0; x < 5; x++) site(g, x, 1);
    const u = unit(g, 'Outback Strider', 0, 1, { immobile: true });
    expect(neighborsFor(u, g)).toEqual([]);
    u.immobile = false;
    g.board[1][2].site!.name = 'Gnome Hollows';
    expect(neighborsFor(u, g)).not.toContainEqual(destination(4, 1));
  });
  it('Arcade of Bones allows Undead to move through occupied and water sites in its row, after one normal entry step', () => {
    const g = setup(); for (let x = 0; x < 5; x++) site(g, x, 1, x === 2); site(g, 0, 2); site(g, 4, 0);
    const u = unit(g, 'Undead Walker', 0, 2, { subTypes: ['Undead'] });
    unit(g, 'Occupant', 2, 1);
    const arcade: Artifact = { id: 'arcade', kind: 'Artifact', name: 'Arcade of Bones', player: 1, owner: 1, x: 0, y: 1, region: 'surface', carriedBy: null };
    g.artifacts.push(arcade); g.board[1][0].artifacts.push(arcade);
    expect(neighborsFor(u, g)).toContainEqual(destination(4, 1));
    expect(neighborsFor(u, g)).not.toContainEqual(destination(4, 0));
    expect(moveAlongBasicMovementPath(g, u, destination(4, 1)).reached).toBe(true);
  });
  it('Updraft Ridge gives a free departure, even after the normal step was used to arrive there', () => {
    const g = setup(); for (let x = 0; x < 4; x++) site(g, x, 1, false, x === 1 ? 'Updraft Ridge' : 'Plain');
    const u = unit(g, 'Airborne Minion', 0, 1, { airborne: true });
    expect(neighborsFor(u, g)).toContainEqual(destination(2, 1));
    expect(neighborsFor(u, g)).not.toContainEqual(destination(3, 1));
    expect(moveAlongBasicMovementPath(g, u, destination(2, 1)).reached).toBe(true);
  });
  it('free edges can be used when the paid-step allowance is zero, but special movement can opt out', () => {
    const g = setup(); for (let x = 0; x < 5; x++) site(g, x, 1);
    const u = unit(g, 'East-West Dragon', 0, 1, { airborne: true });
    expect(neighborsFor(u, g, { maxSteps: 0 })).toContainEqual(destination(4, 1));
    expect(neighborsFor(u, g, { maxSteps: 1, allowFreeSteps: false })).not.toContainEqual(destination(4, 1));
  });
  it('excludes a defender stopped by an intermediate disable instead of letting it strike remotely', async () => {
    const g = setup();
    for (let x = 0; x < 3; x++) { site(g, x, 1); g.board[1][x].site!.controller = 2; }
    const dragon = unit(g, 'East-West Dragon', 0, 1, { player: 2, airborne: true });
    unit(g, 'Root Spider', 1, 1, { region: 'underground', burrowing: true, tapped: true });
    const attacker = unit(g, 'Attacker', 2, 1, { power: 1, atk: 1, def: 20 });
    const target = unit(g, 'Original Target', 2, 1, { player: 2, power: 0, atk: 0, def: 20, tapped: true });
    for (const avatar of Object.values(g.avatars)) avatar.tapped = true;
    // The route is offered before movement; stepping over the Spider disables
    // the Dragon, so it must stop before reaching the battle square.
    expect(neighborsFor(dragon, g)).toContainEqual(destination(2, 1));
    await withCpuResolutionContext(g, () => resolveMoveAndAttack(g, 1, attacker.id, destination(2, 1), { preferredTargetUnitId: target.id }));
    expect([dragon.x, dragon.y]).toEqual([1, 1]);
    expect(attacker.damage).toBe(0);
    expect(target.damage).toBe(1);
    expect(g.log.some(line => /East-West Dragon stops short and cannot join the defense/.test(line))).toBe(true);
    expect(g.log.some(line => /^Defenders:.*East-West Dragon/.test(line))).toBe(false);
  });
});
