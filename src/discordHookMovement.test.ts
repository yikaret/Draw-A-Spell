import { describe, expect, it } from 'vitest';
import {
  activateMeatHook, activateNellyLongarms, disableUnitUntilNextTurn, isMinionDisabledHere, moveUnitTo, neighborsFor, runPlacedSiteGenesisForTest,
  settleTriggeredWork, siteAbilitiesSuppressedAt, startGameForTest, unitArrayAtRegion,
  withModalQueueForTest, type Artifact, type Card, type Game, type PlayerId, type Token,
} from './App';
import { runSpell } from './abilities/spells';

function realm(): Game {
  const avatar: Extract<Card, { kind: 'Avatar' }> = {
    id: 'sorcerer', kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', element: 'Air', life: 20, power: 1,
  };
  const g = startGameForTest({
    avatars: { 1: { card: avatar }, 2: { card: { ...avatar, id: 'opponent' } } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  Object.assign(g, { turn: 1, turnNumber: 4, phase: 'Main', viewRegion: 'surface' });
  for (const [y, row] of g.board.entries()) for (const [x, cell] of row.entries()) {
    cell.site = { id: `site:${x},${y}`, name: 'Steppe', type: 'Site', controller: 1, elements: ['Earth'], isWater: false };
  }
  return g;
}

function unit(g: Game, name: string, player: PlayerId, x: number, y: number, extras: Partial<Token> = {}): Token {
  const token: Token = {
    id: name, name, kind: 'Token', player, x, y, region: 'surface', element: 'Earth',
    power: 3, atk: 3, def: 9, damage: 0, tapped: false, carrying: [], ...extras,
  };
  g.board[y][x].units.push(token);
  return token;
}

function meatHook(g: Game, bearer: Token): Artifact {
  const hook: Artifact = {
    id: 'hook', name: 'Meat Hook', kind: 'Artifact', player: bearer.player, owner: bearer.player,
    x: bearer.x, y: bearer.y, region: bearer.region, carriedBy: bearer.id, subTypes: ['Weapon'],
  };
  g.artifacts.push(hook);
  bearer.carrying.push(hook.id);
  return hook;
}

function reach(g: Game, mover: Token, x: number, y: number): boolean {
  return neighborsFor(mover, g, { maxSteps: 1, allowFreeSteps: false })
    .some(p => p.x === x && p.y === y && p.region === mover.region);
}

describe('Discord rulings: Perilous Bridge, forced projectile pulls and oversized arrival', () => {
  for (const airborne of [false, true]) {
    it(`lets Grapple Shot hit across the bridge but only pulls an ${airborne ? 'Airborne' : 'eligible grounded'} ally as far as allowed`, async () => {
      const g = realm();
      g.board[2][1].site!.name = 'Perilous Bridge';
      const ally = unit(g, 'Grappling ally', 1, 1, 0, { airborne });
      const target = unit(g, 'Grapple target', 2, 1, 3);
      let offers = 0;
      await withModalQueueForTest(prompt => {
        if (prompt.kind === 'single') prompt.resolve('S');
        else if (prompt.kind === 'confirm') { offers++; prompt.resolve(true); }
        else throw new Error(prompt.title);
      }, async () => expect(await runSpell(g, 1, { name: 'Grapple Shot' }, { kind: 'click', x: 1, y: 0 })).toBe(true));
      expect(g.log.some(line => line.startsWith('Grapple Shot hits Grapple target'))).toBe(true);
      expect(ally.y).toBe(airborne ? 3 : 1);
      expect(offers).toBe(airborne ? 1 : 0);
      expect(target.damage).toBe(airborne ? 3 : 0);
    });

    it(`lets Meat Hook hit across the bridge; ${airborne ? 'an Airborne' : 'a grounded'} target only moves as far as allowed`, async () => {
      const g = realm();
      g.board[2][1].site!.name = 'Perilous Bridge';
      const bearer = unit(g, 'Hook bearer', 1, 1, 0);
      const target = unit(g, 'Hook target', 2, 1, 3, { airborne });
      let offers = 0;
      await withModalQueueForTest(prompt => {
        if (prompt.kind !== 'confirm') throw new Error(prompt.title);
        offers++;
        prompt.resolve(false);
      }, () => activateMeatHook(g, 1, bearer, meatHook(g, bearer), 'S'));
      expect(g.log.some(line => line.startsWith('Meat Hook hits Hook target'))).toBe(true);
      expect(target.y).toBe(airborne ? 0 : 2);
      expect(offers).toBe(airborne ? 1 : 0);
    });
  }

  it('lets Nelly hit but does not offer Submerge when the bridge prevents the target arriving', async () => {
    const g = realm();
    g.board[2][1].site!.name = 'Perilous Bridge';
    Object.assign(g.board[0][1].site!, { isWater: true, elements: ['Water'] });
    const nelly = unit(g, 'Nelly Longarms', 1, 1, 0);
    const target = unit(g, 'Nelly target', 2, 1, 3);
    await withModalQueueForTest(prompt => {
      throw new Error(`Unexpected prompt before arrival: ${prompt.title}`);
    }, () => activateNellyLongarms(g, nelly, 'S'));
    expect(g.log.some(line => line.startsWith('Nelly Longarms hits Nelly target'))).toBe(true);
    expect(target).toMatchObject({ y: 2, region: 'surface' });
  });

  it('pulls a disabled flyer as a grounded target, without making the border block a true teleport', async () => {
    const g = realm();
    g.board[2][1].site!.name = 'Perilous Bridge';
    const bearer = unit(g, 'Hook bearer', 1, 1, 0);
    const target = unit(g, 'Disabled flyer', 2, 1, 3, { airborne: true });
    expect(disableUnitUntilNextTurn(g, target, 1, 'Ice test')).toBe(true);
    await withModalQueueForTest(request => { throw new Error(`Fight offered before arrival: ${request.title}`); },
      () => activateMeatHook(g, 1, bearer, meatHook(g, bearer), 'S'));
    expect(target).toMatchObject({ y: 2, region: 'surface' });
    expect(isMinionDisabledHere(g, target)).toBe(true);
    expect(moveUnitTo(g, target, 1, 1, 'surface', { teleport: true })).toBe(true);
    expect(target).toMatchObject({ y: 1, region: 'surface' });
  });

  it('does not block either direction after an adjacent Leadworks silences the bridge', async () => {
    const g = realm();
    g.board[2][1].site!.name = 'Perilous Bridge';
    const mover = unit(g, 'Grounded mover', 1, 1, 1);
    const returnMover = unit(g, 'Returning mover', 1, 1, 2);
    expect(reach(g, mover, 1, 2)).toBe(false);
    expect(reach(g, returnMover, 1, 1)).toBe(false);
    g.board[2][0].site!.name = 'Leadworks';
    await settleTriggeredWork(g, () => runPlacedSiteGenesisForTest(g, 1, 0, 2, {
      kind: 'Site', id: 'leadworks', name: 'Leadworks', elements: ['Earth'],
    }));
    expect(siteAbilitiesSuppressedAt(g, 1, 2)).toBe(true);
    expect(reach(g, mover, 1, 2)).toBe(true);
    expect(reach(g, returnMover, 1, 1)).toBe(true);
  });

  it('flips its blocked top border immediately when control of Perilous Bridge changes', () => {
    const g = realm();
    const bridge = g.board[2][1].site!;
    bridge.name = 'Perilous Bridge';
    const north = unit(g, 'North walker', 1, 1, 1);
    const south = unit(g, 'South walker', 1, 1, 3);
    const present = unit(g, 'Bridge walker', 1, 1, 2);
    expect([reach(g, north, 1, 2), reach(g, south, 1, 2), reach(g, present, 1, 1), reach(g, present, 1, 3)])
      .toEqual([false, true, false, true]);
    bridge.controller = 2;
    expect([reach(g, north, 1, 2), reach(g, south, 1, 2), reach(g, present, 1, 1), reach(g, present, 1, 3)])
      .toEqual([true, false, true, false]);
  });

  it.each([false, true])('follows a Magellan Globe seam, but still respects a closed border (%s)', async blocked => {
    const g = realm();
    if (blocked) g.board[0][1].site!.name = 'Perilous Bridge';
    const bearer = unit(g, 'Hook bearer', 1, 1, 3);
    const target = unit(g, 'Far-side target', 2, 1, 0);
    const globe: Artifact = {
      id: 'globe', kind: 'Artifact', name: 'Magellan Globe', owner: 1, player: null,
      x: 0, y: 1, region: 'surface', carriedBy: null,
    };
    g.artifacts.push(globe);
    g.board[1][0].artifacts.push(globe);
    let offers = 0;
    await withModalQueueForTest(prompt => {
      if (prompt.kind !== 'confirm') throw new Error(prompt.title);
      offers++;
      prompt.resolve(false);
    }, () => activateMeatHook(g, 1, bearer, meatHook(g, bearer), 'S'));
    expect(g.log.some(line => line.startsWith('Meat Hook hits Far-side target'))).toBe(true);
    expect(target.y).toBe(blocked ? 0 : 3);
    expect(offers).toBe(blocked ? 0 : 1);
  });

  it('stops dragging Mountain Giant on its first shared square and gives the bearer the fight choice', async () => {
    const g = realm();
    const bearer = unit(g, 'Hook bearer', 1, 1, 1);
    const giant = unit(g, 'Mountain Giant', 2, 0, 2, { size2x2: true });
    let offers = 0;
    await withModalQueueForTest(prompt => {
      if (prompt.kind !== 'confirm') throw new Error(prompt.title);
      expect(prompt.message).toContain('Fight Mountain Giant');
      offers++;
      prompt.resolve(true);
    }, () => activateMeatHook(g, 1, bearer, meatHook(g, bearer), 'S'));
    expect(g.log.some(line => line.startsWith('Meat Hook hits Mountain Giant'))).toBe(true);
    expect(giant).toMatchObject({ x: 0, y: 1, damage: 3 });
    expect(unitArrayAtRegion(g, 1, 1, 'surface')).toContain(giant);
    expect(bearer.damage).toBe(3);
    expect(offers).toBe(1);
  });

  it('stops the whole oversized pull when a corner other than the anchor meets the bridge', async () => {
    const g = realm();
    g.board[2][1].site!.name = 'Perilous Bridge';
    const bearer = unit(g, 'Hook bearer', 1, 0, 1);
    const giant = unit(g, 'Mountain Giant', 2, 0, 2, { size2x2: true });
    await withModalQueueForTest(prompt => {
      throw new Error(`Unexpected prompt for a blocked pull: ${prompt.title}`);
    }, () => activateMeatHook(g, 1, bearer, meatHook(g, bearer), 'S'));
    expect(g.log.some(line => line.startsWith('Meat Hook hits Mountain Giant'))).toBe(true);
    expect(giant).toMatchObject({ x: 0, y: 2, damage: 0 });
    expect(bearer.damage).toBe(0);
  });
});
