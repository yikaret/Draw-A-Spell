import { describe, expect, it, vi } from 'vitest';
import {
  applyCpuActionToGame, cpuEngineRootActions, cpuUrgentCombatPlan, endTurnForTest, grantWard, refreshUnitArtifactPassives,
  runStandardCpuDecision, startGameForTest, wardCount, withModalQueueForTest,
  type Artifact, type Card, type Game, type PlayerId, type Token,
} from './App';
import { AggroProfile, ControlProfile, RampProfile } from './ai/profiles';
import { shotDirection } from './ai/cpu/publicCombat';

// These tests ask the live planner for ONE move, then let the normal combat
// engine execute it. A hypothetical Death Blow is not evidence of a win.
const avatarCard = (name: 'Magician' | 'Waveshaper'): Extract<Card, { kind: 'Avatar' }> => ({
  id: name, kind: 'Avatar', name, element: 'Water', life: 20, power: 1,
  code: name === 'Waveshaper' ? 'WAVESHAPER' : 'MAGICIAN',
});
function board() {
  const game = startGameForTest({
    avatars: { 1: { card: avatarCard('Waveshaper') }, 2: { card: avatarCard('Magician') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  game.turn = 1; game.turnNumber = 9;
  Object.assign(game, { _cpuPlayerIds: [1, 2], _gmMode: { enabled: false, rulesActive: true } });
  return game;
}
function ground(g: Game, x: number, y: number, controller: PlayerId = 1) {
  g.board[y][x].site = { id: 'village-' + x + y, type: 'Site', name: 'Humble Village', controller, elements: [], isWater: false };
}
function position(g: Game, who: PlayerId, x: number, y: number) {
  const avatar = g.avatars[who];
  g.board[avatar.y][avatar.x].units = g.board[avatar.y][avatar.x].units.filter(u => u.id !== avatar.id);
  Object.assign(avatar, { x, y, region: 'surface' });
  ground(g, x, y, who);
  g.board[y][x].units.push(avatar);
}
function body(g: Game, name: string, who: PlayerId, x: number, y: number, extra: Partial<Token> = {}) {
  const u: Token = {
    id: name + who + '-' + x + y, kind: 'Token', name, player: who, x, y,
    region: 'surface', power: 2, tapped: false, damage: 0, element: 'Earth', carrying: [], ...extra,
  };
  if (!g.board[y][x].site) ground(g, x, y, who);
  g.board[y][x].units.push(u);
  return u;
}
function door(g: Game, who: PlayerId, protectedThisTurn = false) {
  Object.assign(g.avatars[who], { life: 0, deathsDoor: true });
  g.protectedDD[who] = protectedThisTurn;
}
function readyBoard() {
  const g = board();
  position(g, 1, 2, 3); position(g, 2, 2, 0);
  return g;
}

// Log-based drill, not a reconstruction of hidden hands or the full realm.
// Tile 8 = (2,1), Tile 12 = (1,2), Tile 13 = (2,2).
function mudflowPosition(legionAlreadyInReach: boolean) {
  const g = board();
  g.turn = 2;
  position(g, 1, 1, 2);
  Object.assign(g.avatars[1], { name: 'Magician', avatarCode: 'MAGICIAN', tapped: true });
  door(g, 1);
  position(g, 2, 2, 1);
  Object.assign(g.avatars[2], { name: 'Flamecaller', avatarCode: 'FLAMECALLER', life: 8 });
  g.board[1][2].site = { ...g.board[1][2].site!, name: 'Mudflow', controller: 1 };
  ground(g, 2, 2, 1);
  ground(g, 0, 0);
  g.board[0][0].site = { ...g.board[0][0].site!, name: 'Infusion Factory' };
  const relic: Artifact = { id: 'niniane', kind: 'Artifact', name: 'Amulet of Niniane', owner: 1, player: 1,
    carriedBy: g.avatars[1].id, x: 1, y: 2, region: 'surface' };
  g.avatars[1].carrying.push(relic.id);
  g.artifacts.push(relic);
  g.board[2][1].artifacts.push(relic);
  const legion = body(g, 'Infernal Legion', 2, 2, legionAlreadyInReach ? 2 : 1, { power: 4 });
  return { g, legion };
}

describe('engine-backed urgent combat and public replies', () => {
  it.each([AggroProfile, ControlProfile, RampProfile])(
    '$id uses the real direct attack on a complex board rather than retrying Mudflow',
    async profile => {
      const { g, legion } = mudflowPosition(true);
      expect(cpuEngineRootActions(g, 2, [{ type: 'EndTurn' }])).toContainEqual(expect.objectContaining({
        type: 'MoveAndAttack', attack: { kind: 'site', siteId: g.board[1][2].site!.id },
      }));
      const before = structuredClone(g);
      expect(cpuUrgentCombatPlan(g, 2, profile)).toMatchObject({
        type: 'MoveAndAttack', unitId: legion.id, attack: { kind: 'avatar', playerId: '1' },
      });
      expect(g).toEqual(before);
      g.handSpells[1].push({ id: 'hidden', name: 'Hidden answer', kind: 'Unit', element: 'Earth',
        power: 10, cost: 0, threshold: {}, spellcaster: undefined });
      expect(cpuUrgentCombatPlan(g, 2, profile)).toMatchObject({
        type: 'MoveAndAttack', unitId: legion.id, attack: { kind: 'avatar', playerId: '1' },
      });
      const decision = await runStandardCpuDecision(g, 2, profile);
      expect(decision?.via).toBe('urgent');
      expect(g.winner, g.log.join('\n')).toBe(2);
      expect(g.log).not.toContainEqual(expect.stringContaining('sieges Mudflow'));
    },
  );

  it.each([AggroProfile, ControlProfile, RampProfile])(
    '$id moves off Mudflow to threaten a Death Blow next turn when it cannot attack yet',
    async profile => {
      const { g, legion } = mudflowPosition(false);
      legion.name = 'Ogre Goons';
      const decision = await runStandardCpuDecision(g, 2, profile);
      expect(decision?.action).toMatchObject({
        type: 'MoveAndAttack', unitId: legion.id, path: [{ x: 2, y: 2, region: 'surface' }],
      });
      expect(decision?.action).not.toHaveProperty('attack');
      expect([legion.x, legion.y, legion.tapped]).toEqual([2, 2, true]);
      expect(g.winner).toBeNull();
      endTurnForTest(g);
      endTurnForTest(g);
      g.phase = 'Main'; // Isolated drill: empty libraries.
      await runStandardCpuDecision(g, 2, profile);
      expect(g.winner, g.log.join('\n')).toBe(2);
    },
  );

  it('moves Infernal Legion into a winning blast and then ends the current turn rather than waiting to attack', async () => {
    const { g, legion } = mudflowPosition(false);
    const step = await runStandardCpuDecision(g, 2, AggroProfile);
    expect(step?.action).toMatchObject({ type: 'MoveAndAttack', unitId: legion.id, path: [{ x: 2, y: 2, region: 'surface' }] });
    expect(g.winner).toBeNull();
    const finish = await runStandardCpuDecision(g, 2, AggroProfile);
    expect(finish).toMatchObject({ action: { type: 'EndTurn' }, via: 'urgent' });
    expect(g.winner, g.log.join('\n')).toBe(2);
    expect(g.log).toContainEqual(expect.stringContaining('Infernal Legion deals 3 damage'));
  });

  it('does not prefer ending into simultaneous lethal Infernal Legion damage to both Avatars', () => {
    const { g, legion } = mudflowPosition(true);
    legion.tapped = true;
    door(g, 2);
    expect(cpuUrgentCombatPlan(g, 2, ControlProfile)).not.toEqual({ type: 'EndTurn' });
  });

  it('does not promote a strike absorbed by Ward, first-turn protection, or a ready defender on a complex board', () => {
    const w = mudflowPosition(true); grantWard(w.g.avatars[1], 1, w.g);
    expect(cpuUrgentCombatPlan(w.g, 2, ControlProfile)?.type).toBeUndefined();
    const fresh = mudflowPosition(true); door(fresh.g, 1, true);
    expect(cpuUrgentCombatPlan(fresh.g, 2, AggroProfile)).toBeNull();
    const defended = mudflowPosition(true);
    body(defended.g, 'Ogre Goons', 1, 1, 2);
    const plan = cpuUrgentCombatPlan(defended.g, 2, RampProfile);
    expect(plan).not.toMatchObject({ attack: { kind: 'avatar' } });
  });

  it('does not call a melee hit open when a ready Free City can defend or first strike can kill the attacker', () => {
    const city = mudflowPosition(true);
    city.g.board[2][1].site = { ...city.g.board[2][1].site!, name: 'Free City' };
    expect(cpuUrgentCombatPlan(city.g, 2, ControlProfile)).not.toMatchObject({ attack: { kind: 'avatar' } });
    const first = mudflowPosition(true);
    first.g.avatars[1].power = 5;
    Object.assign(first.g, { _strikeFirstThisTurn: { 1: first.g.turnNumber } });
    expect(cpuUrgentCombatPlan(first.g, 2, ControlProfile)).not.toMatchObject({ attack: { kind: 'avatar' } });
  });

  it.each([AggroProfile, ControlProfile, RampProfile])('$id stops repeating a no-life-loss siege when there is no route', async profile => {
    const { g } = mudflowPosition(false);
    g.board[2][2].site = null;
    const choice = await runStandardCpuDecision(g, 2, profile);
    expect(choice?.action).toEqual({ type: 'EndTurn' });
    expect(g.log).not.toContainEqual(expect.stringContaining('sieges Mudflow'));
  });

  it('retains siege as a way to take real life before Death’s Door', async () => {
    const { g } = mudflowPosition(false);
    g.board[2][2].site = null;
    Object.assign(g.avatars[1], { life: 8, deathsDoor: false });
    const choice = await runStandardCpuDecision(g, 2, RampProfile);
    expect(choice?.action).toMatchObject({ type: 'MoveAndAttack', attack: { kind: 'site' } });
    expect(g.avatars[1].life).toBeLessThan(8);
  });

  it.each([AggroProfile, ControlProfile, RampProfile])(
    '$id recognizes an unprotected Death Blow from a minion, without opening prompts or mutating the game',
    async profile => {
      const g = readyBoard(), foot = body(g, 'Foot Soldier', 1, 2, 1);
      door(g, 2);
      const before = structuredClone(g), modal = vi.fn();
      const plan = await withModalQueueForTest(modal, () => cpuUrgentCombatPlan(g, 1, profile));
      expect(modal).not.toHaveBeenCalled();
      expect(g).toEqual(before);
      expect(plan).toMatchObject({
        type: 'MoveAndAttack', unitId: foot.id, path: [{ x: 2, y: 0, region: 'surface' }],
        attack: { kind: 'avatar', playerId: '2' },
      });
      expect(await applyCpuActionToGame(g, plan!, 1)).toBe(true);
      expect(g.winner, g.log.join('\n')).toBe(1);
    },
  );

  it('can finish with the other seat’s Avatar as the attacker, not a siege against its site', async () => {
    const g = readyBoard();
    position(g, 2, 2, 2); door(g, 1); g.turn = 2;
    g.queue.push({ type: 'TURN_END', pid: 1 }); // retained history, not an unresolved reaction
    const a = cpuUrgentCombatPlan(g, 2, ControlProfile);
    expect(a).toMatchObject({ type: 'MoveAndAttack', unitId: g.avatars[2].id, attack: { kind: 'avatar', playerId: '1' } });
    expect(await applyCpuActionToGame(g, a!, 2)).toBe(true);
    expect(g.winner, g.log.join('\n')).toBe(2);
  });

  it('takes a legal ranged line over two sites; a void break or the wrong direction cannot provide the same finish', async () => {
    const g = readyBoard(), archer = body(g, 'Ranged Archer', 1, 2, 2, { ranged: 2 });
    door(g, 2);
    expect(cpuUrgentCombatPlan(g, 1, AggroProfile)).toBeNull();
    ground(g, 2, 1);
    expect(cpuUrgentCombatPlan(g, 1, AggroProfile, [{ type: 'EndTurn' }])).toBeNull();
    const shot = cpuUrgentCombatPlan(g, 1, AggroProfile);
    expect(shot).toMatchObject({ type: 'ActivateAbility', sourceId: archer.id });
    expect(shotDirection(shot!)).toBe('N');
    expect(await applyCpuActionToGame(g, shot!, 1)).toBe(true);
    expect(g.winner, g.log.join('\n')).toBe(1);
  });

  it('uses Magician’s Peacemaker rather than trading simultaneous Avatar Death Blows', async () => {
    const g = readyBoard(); g.turn = 2;
    position(g, 2, 2, 2);
    for (const p of [1, 2] as const) door(g, p);
    const shooter = g.avatars[2];
    const bow: Artifact = {
      id: 'peacemaker', kind: 'Artifact', name: 'Peacemaker Arbalest', owner: 2, player: 2,
      carriedBy: shooter.id, region: 'surface', x: shooter.x, y: shooter.y,
    };
    shooter.carrying.push(bow.id);
    g.artifacts.push(bow); g.board[shooter.y][shooter.x].artifacts.push(bow);
    refreshUnitArtifactPassives(g, shooter);
    const shot = cpuUrgentCombatPlan(g, 2, ControlProfile);
    expect(shot).toMatchObject({ type: 'ActivateAbility', sourceId: shooter.id });
    expect(shotDirection(shot!)).toBe('S');
    expect(await applyCpuActionToGame(g, shot!, 2)).toBe(true);
    expect(g.winner, 'no counterstrike accompanies a ranged shot').toBe(2);
  });

  it('uses two distinct attackers through one Ward, then re-plans on the real new board', async () => {
    const g = readyBoard();
    const first = body(g, 'Foot Soldier', 1, 2, 1);
    const second = body(g, 'Ogre Goons', 1, 3, 0, { power: 3 });
    door(g, 2); grantWard(g.avatars[2], 1, g);
    const strike = cpuUrgentCombatPlan(g, 1, RampProfile);
    expect(strike).toMatchObject({ type: 'MoveAndAttack', attack: { kind: 'avatar', playerId: '2' } });
    expect(await applyCpuActionToGame(g, strike!, 1)).toBe(true);
    expect(wardCount(g.avatars[2])).toBe(0);
    expect(g.winner, 'Ward prevents the first actual Death Blow').toBeNull();
    const again = cpuUrgentCombatPlan(g, 1, RampProfile);
    expect(again).toMatchObject({ type: 'MoveAndAttack', attack: { kind: 'avatar', playerId: '2' } });
    if (strike?.type !== 'MoveAndAttack' || again?.type !== 'MoveAndAttack') throw new Error('Expected a melee sequence');
    expect(new Set([strike.unitId, again.unitId])).toEqual(new Set([first.id, second.id]));
    expect(await applyCpuActionToGame(g, again, 1)).toBe(true);
    expect(g.winner, g.log.join('\n')).toBe(1);
  });

  it('does not spend the urgent finish override on protected Death’s Door, even with two ready attackers', () => {
    const g = readyBoard();
    body(g, 'Foot Soldier', 1, 2, 1);
    body(g, 'Ogre Goons', 1, 3, 0);
    door(g, 2, true);
    expect(cpuUrgentCombatPlan(g, 1, AggroProfile)).toBeNull();
    expect(g.winner).toBeNull();
    expect(g.protectedDD[2]).toBe(true);
  });

  it('moves its vulnerable Avatar beyond a visible enemy that will untap, instead of waiting for a Death Blow', async () => {
    const g = readyBoard();
    position(g, 1, 2, 2);
    // This is the only retreat outside the Goons' one-step reach; the
    // starting square (2,3) is also safe so remove that unused site.
    g.board[3][2].site = null;
    ground(g, 3, 2);
    const goons = body(g, 'Ogre Goons', 2, 2, 1, { tapped: true, power: 3 });
    door(g, 1);
    const retreat = cpuUrgentCombatPlan(g, 1, ControlProfile);
    expect(retreat).toMatchObject({ type: 'MoveAndAttack', unitId: g.avatars[1].id, path: [{ x: 3, y: 2, region: 'surface' }] });
    expect(retreat).not.toHaveProperty('attack');
    expect(await applyCpuActionToGame(g, retreat!, 1)).toBe(true);
    expect([g.avatars[1].x, g.avatars[1].y]).toEqual([3, 2]);
    expect(goons.tapped, 'forecast did not untap the real enemy').toBe(true);
    expect(g.winner).toBeNull();
  });

  it('leaves a potentially defendable or unresolved compulsory position to the normal engine', () => {
    const g = readyBoard();
    body(g, 'Foot Soldier', 1, 2, 1);
    body(g, 'Ogre Goons', 2, 3, 0);
    door(g, 2);
    expect(cpuUrgentCombatPlan(g, 1, AggroProfile)).toBeNull();
    g.board[0][3].units = [];
    expect(cpuUrgentCombatPlan(g, 1, AggroProfile, [])).toBeNull();
  });
});
