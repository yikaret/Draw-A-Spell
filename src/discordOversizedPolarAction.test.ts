import { expect, it } from 'vitest';
import {
  disableUnitUntilNextTurn, moveUnitTo, neighborsFor, pendingMoveOptionsFor, resolveMoveAndAttack, resolveWhirlingBladesClick, startGameForTest, unitArrayAtRegion,
  withModalQueueForTest, type Artifact, type Card, type Token,
} from './App';
import { runSpell } from './abilities/spells';

function realm(options: { globe?: boolean; top?: boolean } = {}) {
  const sorcerer: Extract<Card, { kind: 'Avatar' }> = {
    id: 'avatar', kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', element: 'Air', life: 20, power: 1,
  };
  const g = startGameForTest({
    avatars: { 1: { card: sorcerer }, 2: { card: { ...sorcerer, id: 'opponent' } } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  Object.assign(g, { turn: 1, turnNumber: 5, phase: 'Main' });
  for (const [y, row] of g.board.entries()) for (const [x, cell] of row.entries()) {
    cell.site = { id: `site:${x},${y}`, name: 'Steppe', type: 'Site', controller: 1, elements: ['Earth'], isWater: false };
  }
  function minion(name: string, x: number, y: number, extras: Partial<Token> = {}) {
    const u: Token = {
      id: name, name, kind: 'Token', player: 1, x, y, region: 'surface', element: 'Earth',
      power: 6, atk: 6, def: 6, tapped: false, damage: 0, carrying: [], ...extras,
    };
    g.board[y][x].units.push(u);
    return u;
  }
  const giant = minion('Mountain Giant', 0, options.top === false ? 2 : 0, { size2x2: true });
  const explorer = options.top === false ? minion('Ruler of Thul', 4, 1) : minion('Polar Explorers', 1, 0);
  if (options.globe) {
    const a: Artifact = { id: 'globe', kind: 'Artifact', name: 'Magellan Globe', owner: 1, player: null, x: 0, y: 1, region: 'surface', carriedBy: null };
    g.artifacts.push(a);
    g.board[1][0].artifacts.push(a);
  }
  return { g, giant, minion, explorer };
}

const seam = { x: 0, y: 3, region: 'surface' } as const;

it.each([false, true])('offers Mountain Giant a one-step north Move & Attack action (Magellan Globe %s)', globe => {
  const { g, giant } = realm({ globe });
  expect(unitArrayAtRegion(g, 1, 0, 'surface')).toContain(giant);
  expect(unitArrayAtRegion(g, 1, 1, 'surface')).toContain(giant);
  expect(pendingMoveOptionsFor(g, giant, 1)).toContainEqual(expect.objectContaining({ ...seam, steps: 1 }));
  // Unrelated move effects are not offered a tile which would need this
  // action's asynchronous landing resolution.
  expect(neighborsFor(giant, g).some(p => p.x === seam.x && p.y === seam.y)).toBe(globe);
});

it.each([0, 2])('lets the controller choose a tied legal side in a real Move & Attack (%s)', async landingY => {
  const { g, giant } = realm();
  let choices = 0;
  await withModalQueueForTest(req => {
    if (req.kind !== 'single' || req.title !== 'Realm edge — settle oversized unit') throw new Error(req.title);
    choices++;
    expect(req.pid).toBe(1);
    expect(req.allowCancel).toBe(false);
    expect(req.options.map(o => o.value)).toEqual(['0,0,surface', '0,2,surface']);
    expect(unitArrayAtRegion(g, 1, 0, 'surface')).toContain(giant);
    expect(unitArrayAtRegion(g, 1, 3, 'surface')).toContain(giant);
    req.resolve(`0,${landingY},surface`);
  }, () => resolveMoveAndAttack(g, 1, giant.id, seam, { skipAttack: true }));
  expect(choices).toBe(1);
  expect(giant).toMatchObject({ x: 0, y: landingY, tapped: true });
  expect(g.board.flat().filter(cell => cell.units.includes(giant))).toHaveLength(4);
  expect(unitArrayAtRegion(g, 1, landingY + 1, 'surface')).toContain(giant);
  expect(g.log.some(line => /moves to/.test(line) && line.startsWith('Mountain Giant'))).toBe(true);
});

it('handles a bottom-origin step using a remote allied Ruler of Thul', async () => {
  const { g, giant } = realm({ top: false });
  expect(pendingMoveOptionsFor(g, giant, 1)).toContainEqual(expect.objectContaining({ ...seam, steps: 1 }));
  await withModalQueueForTest(req => {
    if (req.kind !== 'single' || req.title !== 'Realm edge — settle oversized unit') throw new Error(req.title);
    req.resolve('0,0,surface');
  }, () => resolveMoveAndAttack(g, 1, giant.id, seam, { skipAttack: true }));
  expect(giant).toMatchObject({ x: 0, y: 0, tapped: true });
});

it('does not prompt when only one closest landing is legal', async () => {
  const { g, giant } = realm();
  g.board[2][0].site = null;
  await withModalQueueForTest(req => { throw new Error(`Unexpected prompt: ${req.title}`); },
    () => resolveMoveAndAttack(g, 1, giant.id, seam, { skipAttack: true }));
  expect(giant).toMatchObject({ x: 0, y: 0, tapped: true });
});

it('does not move or tap if the transient footprint has no usable destination', async () => {
  const { g, giant } = realm();
  g.board[3][1].site = null;
  expect(pendingMoveOptionsFor(g, giant, 1).some(p => p.x === seam.x && p.y === seam.y)).toBe(false);
  await resolveMoveAndAttack(g, 1, giant.id, seam, { skipAttack: true });
  expect(giant).toMatchObject({ x: 0, y: 0, tapped: false });
});

it('destroys a minion on the transient seam if legal placements disappear during the prompt', async () => {
  const { g, giant } = realm();
  await withModalQueueForTest(req => {
    if (req.kind !== 'single' || req.title !== 'Realm edge — settle oversized unit') throw new Error(req.title);
    for (const row of g.board) for (const cell of row) cell.site = null;
    req.resolve('0,2,surface');
  }, () => resolveMoveAndAttack(g, 1, giant.id, seam, { skipAttack: true }));
  expect(g.board.flat().some(cell => cell.units.some(u => u.id === giant.id))).toBe(false);
  expect(g.log).toContainEqual(expect.stringContaining('cannot settle into a legal footprint'));
});

it.each([0, 2])('continues a declared attack only if the chosen side still shares the battle location (%s)', async landingY => {
  const { g, giant, minion } = realm();
  const target = minion('Target past the seam', 0, 3, { player: 2, def: 12, atk: 1 });
  Object.assign(g, { _cpuPlayerIds: [2] });
  await withModalQueueForTest(req => {
    if (req.kind === 'confirm' && req.title === 'Mountain Giant — Confirm Attack') { req.resolve(true); return; }
    if (req.kind !== 'single' || req.title !== 'Realm edge — settle oversized unit') throw new Error(req.title);
    req.resolve(`0,${landingY},surface`);
  }, () => resolveMoveAndAttack(g, 1, giant.id, seam, { quickAttack: true, preferredTargetUnitId: target.id, battleFocus: seam }));
  expect(target.damage).toBe(landingY === 2 ? 6 : 0);
});

it('lets enemies intercept on the actual side, not the abandoned target side', async () => {
  const { g, giant, minion } = realm();
  const target = minion('Target past the seam', 0, 3, { player: 2 });
  minion('Interceptor on the landing side', 0, 0, { player: 2 });
  let intercept = 0;
  await withModalQueueForTest(req => {
    if (req.kind !== 'single') throw new Error(req.title);
    if (req.title === 'Realm edge — settle oversized unit') { req.resolve('0,0,surface'); return; }
    if (req.title !== 'Intercept') throw new Error(req.title);
    expect(req.options.map(o => o.label)).toEqual(['Interceptor on the landing side']);
    intercept++;
    req.resolve(null);
  }, () => resolveMoveAndAttack(g, 1, giant.id, seam, { quickAttack: true, preferredTargetUnitId: target.id, battleFocus: seam }));
  expect(intercept).toBe(1);
  expect(target.damage).toBe(0);
});

it('does not offer an attack after an interrupted move leaves the Giant disabled', async () => {
  const { g, giant, minion } = realm();
  const target = minion('Target past the seam', 0, 3, { player: 2, tapped: true });
  await withModalQueueForTest(req => {
    if (req.kind !== 'single' || req.title !== 'Realm edge — settle oversized unit') throw new Error(req.title);
    expect(disableUnitUntilNextTurn(g, giant, 2, 'Entry reaction')).toBe(true);
    req.resolve('0,2,surface');
  }, () => resolveMoveAndAttack(g, 1, giant.id, seam, { quickAttack: true, preferredTargetUnitId: target.id, battleFocus: seam }));
  expect(giant).toMatchObject({ x: 0, y: 2, tapped: true });
  expect(target.damage).toBe(0);
});

it('plans the temporary seam as a second step from an intermediate edge location', async () => {
  const { g, giant } = realm();
  expect(moveUnitTo(g, giant, 0, 1, 'surface', { teleport: true })).toBe(true);
  giant.movementPlus = 1;
  expect(pendingMoveOptionsFor(g, giant, 1)).toContainEqual(expect.objectContaining({ ...seam, steps: 2 }));
  await withModalQueueForTest(req => {
    if (req.kind !== 'single' || req.title !== 'Realm edge — settle oversized unit') throw new Error(req.title);
    req.resolve('0,2,surface');
  }, () => resolveMoveAndAttack(g, 1, giant.id, seam, { skipAttack: true }));
  expect(giant).toMatchObject({ x: 0, y: 2, tapped: true });
});

it.each([0, 2])('continues a planned second step from the actual landing only if reachable (%s)', async landingY => {
  const { g, giant, explorer } = realm();
  moveUnitTo(g, explorer, 0, 0, 'surface', { teleport: true });
  giant.movementPlus = 1;
  const destination = { x: 1, y: 2, region: 'surface' } as const;
  expect(pendingMoveOptionsFor(g, giant, 1)).toContainEqual(expect.objectContaining({ ...destination, steps: 2 }));
  await withModalQueueForTest(req => {
    if (req.kind !== 'single' || req.title !== 'Realm edge — settle oversized unit') throw new Error(req.title);
    req.resolve(`0,${landingY},surface`);
  }, () => resolveMoveAndAttack(g, 1, giant.id, destination, { skipAttack: true }));
  expect(giant).toMatchObject({ x: landingY === 2 ? 1 : 0, y: landingY, tapped: true });
});

it.each([0, 2])('Defend uses the eventual footprint and never fights from the transient seam (%s)', async landingY => {
  const { g, giant, explorer, minion } = realm();
  giant.player = 2;
  explorer.player = 2;
  // Battle on the Giant's far-side corner, not its eventual storage anchor.
  const battle = { x: 1, y: 3, region: 'surface' } as const;
  const attacker = minion('Attacker on the far side', 1, 3, { atk: 4, def: 15 });
  const victim = minion('Original target', 1, 3, { player: 2, def: 12, atk: 1 });
  let chose = false;
  await withModalQueueForTest(req => {
    if (req.kind === 'confirm' && ['Attacker on the far side — Confirm Attack', 'Defend'].includes(req.title)) { req.resolve(true); return; }
    if (req.kind === 'confirm' && req.title === 'Defender Option') { req.resolve(false); return; }
    if (req.kind === 'multi' && req.title === 'Defend') {
      const option = req.options.find(o => String(o.label).includes('Mountain Giant'));
      expect(option).toBeDefined(); req.resolve([option!.value]); return;
    }
    if (req.kind === 'single' && req.title === 'Realm edge — settle oversized unit') {
      expect(req.pid).toBe(2); chose = true; req.resolve(`0,${landingY},surface`); return;
    }
    throw new Error(req.title);
  }, () => resolveMoveAndAttack(g, 1, attacker.id, battle, { quickAttack: true, preferredTargetUnitId: victim.id }));
  expect(chose).toBe(true);
  expect(giant).toMatchObject({ x: 0, y: landingY, damage: landingY === 2 ? 4 : 0, tapped: true });
  expect(victim.damage).toBe(landingY === 2 ? 0 : 4);
});

it('Second Wind grants the seam step without using the minion’s tap action', async () => {
  const { g, giant } = realm();
  giant.summonedThisTurn = true;
  await withModalQueueForTest(req => {
    if (req.kind !== 'single') throw new Error(req.title);
    if (req.title === 'Second Wind') {
      const option = req.options.find(o => String(o.label).includes('Tile 16 '));
      expect(option).toBeDefined(); req.resolve(option!.value); return;
    }
    if (req.title === 'Realm edge — settle oversized unit') { req.resolve('0,2,surface'); return; }
    throw new Error(req.title);
  }, async () => expect(await runSpell(g, 1, { name: 'Second Wind' }, { kind: 'click', x: 0, y: 0 })).toBe(true));
  expect(giant).toMatchObject({ x: 0, y: 2, tapped: false });
});

it('Tactical Move can declare a step through the seam and a second step from its actual landing', async () => {
  const { g, giant } = realm();
  let selectedUnit = false, declared = 0;
  await withModalQueueForTest(req => {
    if (req.kind !== 'single') throw new Error(req.title);
    if (req.title === 'Tactical Move') {
      req.resolve(selectedUnit ? 'done' : giant.id); selectedUnit = true; return;
    }
    if (req.title === 'Tactical Move — Mountain Giant') {
      const key = declared++ === 0 ? '0,2,surface' : '1,2,surface';
      expect(req.options.some(o => o.value === key)).toBe(true); req.resolve(key); return;
    }
    if (req.title === 'Realm edge — settle oversized unit') { req.resolve('0,2,surface'); return; }
    throw new Error(req.title);
  }, async () => expect(await runSpell(g, 1, { name: 'Tactical Move' }, { kind: 'immediate' })).toBe(true));
  expect(declared).toBe(2);
  expect(giant).toMatchObject({ x: 1, y: 2, tapped: false });
});

it('Whirling Blades strikes a transient-only location once and keeps the final footprint legal', async () => {
  const { g, giant, minion } = realm();
  const foe = minion('Enemy on the briefly occupied side', 0, 3, { player: 2, def: 10 });
  expect(await runSpell(g, 1, { name: 'Whirling Blades' }, { kind: 'click', x: 0, y: 0, targetRegion: 'surface' })).toBe(true);
  await withModalQueueForTest(req => {
    if (req.kind !== 'single' || req.title !== 'Realm edge — settle oversized unit') throw new Error(req.title);
    req.resolve('0,0,surface');
  }, () => resolveWhirlingBladesClick(g, seam.x, seam.y));
  expect(giant).toMatchObject({ x: 0, y: 0 });
  expect(foe.damage).toBe(0);
  await resolveWhirlingBladesClick(g, 4, 3);
  expect(foe.damage).toBe(6);
  expect(unitArrayAtRegion(g, seam.x, seam.y, 'surface')).not.toContain(giant);
});

it('Leap Attack resolves the landing before striking only the enemies sharing the final footprint', async () => {
  const { g, giant, minion } = realm();
  const north = minion('Enemy left behind', 0, 0, { player: 2, def: 10 });
  const south = minion('Enemy at eventual landing', 1, 3, { player: 2, def: 10 });
  await withModalQueueForTest(req => {
    if (req.kind !== 'single') throw new Error(req.title);
    if (req.title === 'Leap Attack') {
      req.resolve(req.options.some(o => o.value === giant.id) ? giant.id : '0,3,surface'); return;
    }
    if (req.title === 'Realm edge — settle oversized unit') { req.resolve('0,2,surface'); return; }
    throw new Error(req.title);
  }, async () => expect(await runSpell(g, 1, { name: 'Leap Attack' }, { kind: 'immediate' })).toBe(true));
  expect(giant).toMatchObject({ x: 0, y: 2, tapped: false });
  expect(south.damage).toBe(6);
  expect(north.damage).toBe(0);
});
