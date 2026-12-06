import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  activateRiderAction, beginCastFromHand, disableUnitUntilNextTurn, endTurnForTest, fight, gainLanceToken,
  grantUnitStealth, grantWard, handleUnitSummoned, isMinionDisabledHere, killUnitDirect,
  mapRowToCard, normalizePoolRows, pendingMoveAttackPossible, pendingMoveDirectAttackTargetsAt,
  pendingMoveOptionsFor, playUnitFromHand, refreshUnitArtifactPassives, resolveMoveAndAttack, resolvePendingPlayOnCell,
  startGameForTest, unitAbilityValueNow, wardCount, withModalQueueForTest,
  type Artifact, type Card, type Game, type PlayerId, type Token,
} from './App';
import { runSpell } from './abilities/spells';

type MinionCard = Extract<Card, { kind: 'Unit' }>;
const catalog = normalizePoolRows(JSON.parse(readFileSync(new URL('../public/cards.sorcery.pool.json', import.meta.url), 'utf8')));

function catalogCard(name: string): Card {
  const row = catalog.find(row => row.name === name);
  const card = row && mapRowToCard(row);
  if (!card) throw new Error(`Missing card: ${name}`);
  return card;
}

function minionCard(name: string): MinionCard {
  const card = catalogCard(name);
  if (card?.kind !== 'Unit') throw new Error(`Missing minion: ${name}`);
  return card;
}

function realm(): Game {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
    id, name: 'Sorcerer', kind: 'Avatar', element: 'Air', code: 'SORCERER', power: 1, life: 20,
  });
  const game = startGameForTest({
    avatars: { 1: { card: avatar('p1') }, 2: { card: avatar('p2') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  Object.assign(game, { turn: 1, turnNumber: 5, phase: 'Main', firstTurnSiteLock: { 1: false, 2: false } });
  for (const [y, row] of game.board.entries()) for (const [x, cell] of row.entries()) {
    cell.site = { id: `ground-${x}-${y}`, name: 'Test Ground', type: 'Site', controller: 1, elements: ['Air', 'Earth'], isWater: false };
  }
  return game;
}

function minion(game: Game, name: string, player: PlayerId, x = 2, y = 1,
  overrides: Partial<Token> = {}): Token & { _srcCard: MinionCard; _ownerPid: PlayerId } {
  const card = minionCard(name);
  const token = {
    ...card, kind: 'Token' as const, id: `${name}-${x}-${y}-${player}`, _srcCard: card, _ownerPid: player,
    player, x, y, region: 'surface' as const, tapped: false, summonedThisTurn: false, damage: 0, carrying: [],
    ...overrides,
  };
  game.board[y][x].units.push(token);
  return token;
}

async function castBane(game: Game): Promise<Token> {
  const bane = minionCard('Bane of Aventis');
  game.handSpells[1].push(bane);
  Object.assign(game, { _pendingUnitMode: { pid: 1, cardId: bane.id, source: 'hand', region: 'surface' } });
  await withModalQueueForTest(request => {
    if (request.kind !== 'single') throw new Error(request.title);
    request.resolve(request.options.find(option => option.value === 'surface')?.value);
  }, () => playUnitFromHand(game, 1, 2, 1, 'surface'));
  const body = game.board[1][2].units.find(unit => unit.kind === 'Token' && unit.name === bane.name);
  expect(body, game.log.join('\n')).toBeDefined();
  return body as Token;
}

async function carry(game: Game, parasite: Token, passenger: Token, action: 'pickup' | 'drop' = 'pickup') {
  await withModalQueueForTest(request => {
    if (request.kind !== 'single') throw new Error(request.title);
    expect(request.options.some(option => option.value === passenger.id)).toBe(true);
    request.resolve(passenger.id);
  }, async () => expect(await activateRiderAction(game, parasite.player, parasite.id, action)).toBe(true));
}

describe('Bane of Aventis snapshots effective Ward before changing control', () => {
  it.each([1, 3])('retains both Warded minions after the King dies from either side (king x=%s)', async (kingX) => {
    const game = realm();
    const king = minion(game, 'King of the Realm', 2, kingX);
    const servant = minion(game, 'Castle Servants', 2, 4 - kingX);
    await handleUnitSummoned(game, 2, king, king._srcCard);
    expect(grantWard(king, 1, game)).toBe(1);
    expect(grantWard(servant, 1, game)).toBe(1);
    const bane = await castBane(game);
    expect([king.player, servant.player]).toEqual([1, 1]);
    expect([wardCount(king), wardCount(servant)]).toEqual([1, 1]);
    killUnitDirect(game, bane);
    killUnitDirect(game, king);
    expect(servant.player).toBe(1);
    killUnitDirect(game, servant);
    expect(game.cemetery[2].map(card => card.name)).toContain('Castle Servants');
  });

  it('makes a temporarily allied Warded minion stay after Betrayal expires', async () => {
    const game = realm(), servant = minion(game, 'Castle Servants', 2, 1);
    expect(await runSpell(game, 1, { name: 'Betrayal' }, { kind: 'click', x: servant.x, y: servant.y })).toBe(true);
    expect(servant.player).toBe(1);
    // Betrayal would break an enemy's existing Ward; gain it after the spell.
    expect(grantWard(servant, 1, game)).toBe(1);
    killUnitDirect(game, await castBane(game));
    endTurnForTest(game);
    expect(game.turn).toBe(2);
    expect(servant).not.toHaveProperty('_betrayalCaster');
    expect(servant.player).toBe(1);
    expect(wardCount(servant)).toBe(1);
    expect(game.log).toContain('Betrayal ends; Player 1 still controls Castle Servants.');
    expect(game.log).not.toContain('Castle Servants returns to Player 2 as Betrayal ends.');
  });

  it('reports the actual return when Betrayal is the only control change', async () => {
    const game = realm(), servant = minion(game, 'Castle Servants', 2, 1);
    expect(await runSpell(game, 1, { name: 'Betrayal' }, { kind: 'click', x: servant.x, y: servant.y })).toBe(true);
    expect(servant.player).toBe(1);
    endTurnForTest(game);
    expect(servant.player).toBe(2);
    expect(game.log).toContain('Castle Servants returns to Player 2 as Betrayal ends.');
  });

  it('counts a Warded oversized minion only once across its occupied locations', async () => {
    const game = realm(), giant = minion(game, 'Mountain Giant', 2, 0, 0);
    const locs = [[0, 0], [1, 0], [0, 1], [1, 1]];
    Object.assign(giant, { size2x2: true, _multiTileLocations: locs.map(([x, y]) => ({ x, y, region: 'surface' })) });
    for (const [x, y] of locs.slice(1)) game.board[y][x].units.push(giant);
    expect(grantWard(giant, 1, game)).toBe(1);
    await castBane(game);
    expect(giant.player).toBe(1);
    expect(game.log.filter(line => /Bane of Aventis .*Mountain Giant/.test(line))).toHaveLength(1);
  });

  it('ignores a disabled captive even if a save still contains its stale Ward mark', async () => {
    const game = realm();
    const parasite = minion(game, 'Hyperparasite', 1, 1);
    const captive = minion(game, 'Castle Servants', 2, 1);
    await carry(game, parasite, captive);
    expect(isMinionDisabledHere(game, captive)).toBe(true);
    Object.assign(captive, { _ward: 1 }); // Legacy snapshot with an unnormalized Ward.
    await castBane(game);
    expect(captive.player).toBe(2);
    expect(wardCount(captive)).toBe(0);
  });
});

describe('Hyperparasite and Disabled fight participation', () => {
  it.each([false, true])('can attack its captive, which cannot counterstrike (Lance=%s)', async (withLance) => {
    const game = realm(), parasite = minion(game, 'Hyperparasite', 1);
    const captive = minion(game, 'Castle Servants', 2, 2, 1, { power: 8, atk: 1, def: 8 });
    if (withLance) gainLanceToken(game, captive);
    await carry(game, parasite, captive);
    expect(isMinionDisabledHere(game, captive)).toBe(true);
    await withModalQueueForTest(request => {
      if (request.kind !== 'confirm') throw new Error(request.title);
      if (request.title.includes('Confirm Attack')) request.resolve(true);
      else if (request.title === 'Defend') request.resolve(false);
      else throw new Error(request.title);
    }, () => resolveMoveAndAttack(game, 1, parasite.id, { x: parasite.x, y: parasite.y, region: parasite.region },
      { preferredTargetUnitId: captive.id }));
    expect(game.log.some(line => /Hyperparasite attacks Castle Servants/.test(line))).toBe(true);
    expect(captive.damage).toBe(4);
    expect(parasite.damage).toBe(0);
    expect(captive).toHaveProperty('_ridingUnitId', parasite.id);
    expect(isMinionDisabledHere(game, captive)).toBe(true);
    expect(game.artifacts.some(artifact => artifact.carriedBy === captive.id && artifact.name === 'Lance')).toBe(withLance);
  });

  it('permanently removes Ward and Stealth on pickup, without marking the captive as interacting', async () => {
    const game = realm(), parasite = minion(game, 'Hyperparasite', 1);
    const passenger = minion(game, 'Castle Servants', 1);
    expect(grantWard(passenger, 1, game)).toBe(1);
    expect(grantUnitStealth(game, passenger)).toBe(true);
    await carry(game, parasite, passenger);
    expect(wardCount(passenger)).toBe(0);
    expect(passenger.stealth).toBe(false);
    expect(passenger.interactedThisTurn).toBeFalsy();
    await carry(game, parasite, passenger, 'drop');
    expect(isMinionDisabledHere(game, passenger)).toBe(false);
    expect(wardCount(passenger)).toBe(0);
    expect(passenger.stealth).toBe(false);
  });

  it('lets an enabled defender strike a disabled unit forced into a fight, not vice versa', () => {
    const game = realm(), disabled = minion(game, 'Ogre Goons', 1);
    const defender = minion(game, 'Castle Servants', 2, 2, 1, { atk: 1 });
    expect(disableUnitUntilNextTurn(game, disabled, 2, 'Test disable')).toBe(true);
    fight(game, disabled, [defender], true);
    expect(disabled.damage).toBe(1);
    expect(defender.damage).toBe(0);
  });
});

function attackPickerOptions(game: Game, attacker: Token, target: Token) {
  return pendingMoveDirectAttackTargetsAt(game, {
    pending: { pid: attacker.player, unitId: attacker.id }, unit: attacker,
    options: pendingMoveOptionsFor(game, attacker, attacker.player),
  }, target.x, target.y).map(option => option.unit.id);
}

async function freeze(game: Game, target: Token) {
  const card = catalogCard('Freeze');
  if (card.kind !== 'Spell') throw new Error('Expected Freeze to be a Magic spell');
  game.board[0][0].site!.elements.push('Water'); // The actual cast costs one mana and one Water threshold.
  game.handSpells[1].push(card);
  await beginCastFromHand(game, 1, card.id);
  await withModalQueueForTest(request => {
    if (request.kind === 'single' && request.title === 'Freeze') {
      expect(request.options.some(option => option.value === target.id)).toBe(true);
      request.resolve(target.id);
      return;
    }
    if (request.kind !== 'confirm' || request.title !== 'Confirm Spell Cast') throw new Error(request.title);
    request.resolve(true);
  }, () => resolvePendingPlayOnCell(game, target.x, target.y));
  expect(game.cemetery[1]).toContainEqual(expect.objectContaining({ name: 'Freeze' }));
  expect(isMinionDisabledHere(game, target)).toBe(true);
}

async function attack(game: Game, attacker: Token, target: Token) {
  await withModalQueueForTest(request => {
    if (request.kind === 'single' && request.title === 'Intercept') { request.resolve(null); return; }
    if (request.kind !== 'confirm') throw new Error(request.title);
    if (request.title.includes('Confirm Attack')) request.resolve(true);
    else if (/^(Defend|Intercept)/.test(request.title)) request.resolve(false);
    else throw new Error(request.title);
  }, () => resolveMoveAndAttack(game, 1, attacker.id, { x: target.x, y: target.y, region: target.region },
    { preferredTargetUnitId: target.id }));
}

describe('Disabled Airborne in ground combat', () => {
  it.each(['printed', 'equipment'] as const)('hides and restores %s Airborne in the attack picker without changing the card', async source => {
    const game = realm();
    const attacker = minion(game, 'Ogre Goons', 1, 1, 2);
    const target = minion(game, source === 'printed' ? 'Cloud Spirit' : 'Castle Servants', 2, 2, 2);
    if (source === 'equipment') {
      const card = catalogCard('Wings of Invention');
      if (card.kind !== 'ArtifactCard') throw new Error('Expected Wings to be an Artifact spell');
      const wings: Artifact = { id: card.id, name: card.name, kind: 'Artifact', player: 2, owner: 2,
        carriedBy: target.id, x: target.x, y: target.y, region: target.region };
      Object.assign(wings, { _srcCard: card });
      game.artifacts.push(wings);
      target.carrying.push(wings.id);
      refreshUnitArtifactPassives(game, target);
    }
    expect(unitAbilityValueNow(game, target, 'airborne')).toBe(1);
    expect(pendingMoveAttackPossible(game, 1, attacker, target)).toBe(false);
    expect(attackPickerOptions(game, attacker, target)).not.toContain(target.id);

    await freeze(game, target);
    expect(unitAbilityValueNow(game, target, 'airborne')).toBe(0);
    expect(target.airborne).toBe(true);
    expect(pendingMoveAttackPossible(game, 1, attacker, target)).toBe(true);
    expect(attackPickerOptions(game, attacker, target)).toContain(target.id);

    endTurnForTest(game);
    game.phase = 'Main';
    endTurnForTest(game);
    expect(game.turn).toBe(1);
    expect(isMinionDisabledHere(game, target)).toBe(false);
    expect(unitAbilityValueNow(game, target, 'airborne')).toBe(1);
    expect(pendingMoveAttackPossible(game, 1, attacker, target)).toBe(false);
    expect(attackPickerOptions(game, attacker, target)).not.toContain(target.id);
  });

  it('allows an actual grounded attack against a disabled Cloud Spirit, and not an enabled one', async () => {
    const game = realm(), attacker = minion(game, 'Ogre Goons', 1, 1, 2, { atk: 1 });
    const target = minion(game, 'Cloud Spirit', 2, 2, 2);
    await attack(game, attacker, target);
    expect(target.damage).toBe(0);
    expect(game.log.some(line => line.includes('Airborne units cannot be attacked without Airborne.'))).toBe(true);
    expect(attacker.tapped).toBe(true); // The initial movement still paid its cost.

    await freeze(game, target);
    attacker.tapped = false;
    await attack(game, attacker, target);
    expect(target.damage).toBe(1);
    expect(attacker.damage).toBe(0);
    expect(game.log.some(line => line.startsWith('Ogre Goons attacks Cloud Spirit'))).toBe(true);
  });

  it('continues to allow an active flyer to attack another active flyer', async () => {
    const game = realm(), attacker = minion(game, 'Cloud Spirit', 1, 1, 2, { atk: 1, def: 3 });
    const target = minion(game, 'Cloud Spirit', 2, 2, 2);
    expect(attackPickerOptions(game, attacker, target)).toContain(target.id);
    await attack(game, attacker, target);
    expect(target.damage).toBe(1);
    expect(attacker.damage).toBe(2);
  });
});
