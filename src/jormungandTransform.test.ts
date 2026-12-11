import { describe, expect, it } from 'vitest';
import {
  availableMana, beginCastFromHand, getArtifactCurrentPosition, grantUnitStealth, grantWard,
  jormungandLocations, mapRowToCard, pickUpArtifacts, resolvePendingPlayOnCell,
  refreshJormungandOccupancy, startGameForTest, unitArrayAtRegion, unitCannotBeModified, wardCount, withModalQueueForTest,
  type Artifact, type Card, type Game, type Token,
} from './App';
import { runSpell } from './abilities/spells';
import release from './data/releasedCards.json';

function realm(): Game {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
    id, name: 'Sorcerer', kind: 'Avatar', element: 'Water', code: 'SORCERER', power: 1, life: 20,
  });
  const game = startGameForTest({ avatars: { 1: { card: avatar('one') }, 2: { card: avatar('two') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } } });
  Object.assign(game, { turn: 1, turnNumber: 5, phase: 'Main', viewRegion: 'surface' });
  for (const [y, row] of game.board.entries()) for (const [x, cell] of row.entries()) {
    cell.site = { id: `site-${x}-${y}`, name: 'Ordinary Ground', type: 'Site', controller: 1,
      elements: ['Earth'], isWater: false };
  }
  game.board[0][0].site!.name = 'Gnome Hollows';
  Object.assign(game.board[0][1].site!, { name: 'Troll Bridge', controller: 2 });
  Object.assign(game.board[0][2].site!, { elements: ['Water'], isWater: true });
  Object.assign(game.board[1][0].site!, { elements: ['Water'], isWater: true });
  game.board[0][3].site = null;
  return game;
}

function jormungand(): Extract<Card, { kind: 'Unit' }> {
  const row = release.cards.find(entry => entry.definition.name === 'Jormungand')?.definition;
  const form = row && mapRowToCard(row as Parameters<typeof mapRowToCard>[0]);
  if (form?.kind !== 'Unit') throw new Error('Published Jormungand card not found');
  return form;
}

function skeleton(game: Game, x: number, y: number): Token {
  const body: Token = { id: 'skeleton', kind: 'Token', name: 'Skeleton', x, y, region: 'surface',
    element: 'Earth', player: 1, power: 1, atk: 1, def: 1, damage: 0, tapped: true,
    carrying: [], summonedThisTurn: false, subTypes: ['Undead'] };
  game.board[y][x].units.push(body);
  return body;
}

const shapeshiftCard = (id: string): Extract<Card, { kind: 'Spell' }> => ({
  kind: 'Spell', id, name: 'Shapeshift', spellCode: 'SHAPESHIFT', cost: 4, element: 'Water', threshold: { Water: 2 },
});

async function shapeshiftFromHand(game: Game, x: number, y: number) {
  const spell = shapeshiftCard('shapeshift');
  game.handSpells[1].push(spell);
  await beginCastFromHand(game, 1, spell.id);
  await withModalQueueForTest(request => {
    if (request.kind === 'confirm' && request.title === 'Confirm Spell Cast') request.resolve(true);
    else if (request.kind === 'single' && request.title === 'Shapeshift') {
      const choice = request.options.find(option => option.label === 'Choose Jormungand');
      expect(choice).toBeDefined();
      request.resolve(choice?.value);
    } else throw new Error(request.title);
  }, () => resolvePendingPlayOnCell(game, x, y));
  expect(game.cemetery[1]).toContainEqual(expect.objectContaining({ id: spell.id }));
}

describe('Jormungand transformation is a footprint change, not an entry', () => {
  it('retains the physical perimeter when Magellan Globe connects opposite edges', async () => {
    const game = realm(), form = jormungand();
    const serpent = skeleton(game, 2, 2);
    game.decks[1].spellbook = [form];
    await shapeshiftFromHand(game, serpent.x, serpent.y);
    const perimeter = jormungandLocations(game);

    const globe: Artifact = {
      id: 'globe', kind: 'Artifact', name: 'Magellan Globe', owner: 1, player: 1,
      x: 2, y: 2, region: 'surface', carriedBy: null,
    };
    game.artifacts.push(globe);
    game.board[2][2].artifacts.push(globe);
    refreshJormungandOccupancy(game);
    expect(jormungandLocations(game)).toEqual(perimeter);
    expect(serpent).toMatchObject({ _multiTileLocations: perimeter, damage: 0 });
    expect(unitArrayAtRegion(game, 0, 0, 'underground')).toContain(serpent);
    expect(unitArrayAtRegion(game, 2, 2, 'surface')).not.toContain(serpent);
    expect(game.cemetery[1]).not.toContainEqual(expect.objectContaining({ name: form.name }));
  });

  it.each(['interior', 'already in outer Hollows'] as const)('reconciles the board immediately from %s', async startingAt => {
    const game = realm(), form = jormungand();
    const x = startingAt === 'interior' ? 2 : 0, y = startingAt === 'interior' ? 2 : 0;
    const body = skeleton(game, x, y);
    game.decks[1].spellbook = [form];

    await shapeshiftFromHand(game, x, y);

    // Inspect the live board before any location query can refresh its occupancy.
    expect(game.board[2][2].units).not.toContain(body);
    expect(game.board[0][0].units).toContain(body);
    expect(game.board[0][1].units).toContain(body);
    expect(game.board[0][3].units).toContain(body);
    expect(body).toMatchObject({ id: 'skeleton', name: form.name, player: 1,
      _srcCard: { id: form.id }, _multiTileLocations: jormungandLocations(game),
      summonedThisTurn: false, tapped: true, damage: 0 });
    expect(unitArrayAtRegion(game, 0, 0, 'underground')).toContain(body);
    expect(unitArrayAtRegion(game, 2, 0, 'underwater')).toContain(body);
    expect(game.banished[1]).toEqual([]); // The original form was a token, not a physical card.
    expect(game.log.some(line => line.startsWith('Troll Bridge') || /Jormungand (?:moves|is summoned)/.test(line))).toBe(false);
  });

  it('cannot Shapeshift an already immutable Jormungand into a different form', async () => {
    const game = realm(), body = skeleton(game, 2, 2), form = jormungand();
    game.decks[1].spellbook = [form];
    await shapeshiftFromHand(game, body.x, body.y);
    expect(unitCannotBeModified(game, body)).toBe(true);

    const bear: Extract<Card, { kind: 'Unit' }> = { kind: 'Unit', id: 'bear', name: 'Brown Bears',
      element: 'Earth', power: 4, cost: 4, threshold: {}, spellcaster: false };
    game.decks[1].spellbook = [bear];
    let promptCount = 0;
    const resolved = await withModalQueueForTest(request => {
      if (request.kind !== 'single') throw new Error(request.title);
      promptCount++;
      request.resolve(0); // Before the fix, the game incorrectly offered and applied Brown Bears.
    }, () => runSpell(game, 1, shapeshiftCard('follow-up'), { kind: 'click', x: 0, y: 0 }));

    expect(resolved).toBe(false);
    expect(promptCount).toBe(0);
    expect(game.decks[1].spellbook).toEqual([bear]);
    expect(body).toMatchObject({ name: form.name, _srcCard: { id: form.id } });
    expect(unitArrayAtRegion(game, 0, 0, 'surface')).toContain(body);

    const blockedCast = shapeshiftCard('from-hand-follow-up');
    const before = availableMana(game, 1);
    game.handSpells[1].push(blockedCast);
    await beginCastFromHand(game, 1, blockedCast.id);
    await withModalQueueForTest(request => { throw new Error(`Illegal cast offered ${request.title}`); },
      () => resolvePendingPlayOnCell(game, 0, 0));
    expect(availableMana(game, 1)).toBe(before);
    expect(game.handSpells[1]).toContain(blockedCast);
    expect(game.log).toContain('Shapeshift needs an allied minion that can change form.');
  });

  it('loses forbidden marks but keeps the same carried artifact when Shapeshift makes the body immutable', async () => {
    const game = realm(), form = jormungand();
    const old: Extract<Card, { kind: 'Unit' }> = { kind: 'Unit', id: 'servants-card', name: 'Castle Servants',
      element: 'Air', power: 2, cost: 2, threshold: {}, spellcaster: false, subTypes: ['Mortal'] };
    const body: Token = { ...old, kind: 'Token', id: 'servants-in-realm', x: 2, y: 2, player: 1,
      region: 'surface', tapped: false, summonedThisTurn: false, damage: 1, carrying: [] };
    Object.assign(body, { _srcCard: old, _ownerPid: 1 });
    const artifact: Artifact = { kind: 'Artifact', id: 'dagger', name: 'Poisonous Dagger', x: 2, y: 2,
      region: 'surface', player: null, owner: 1, carriedBy: null };
    game.board[2][2].units.push(body);
    game.board[2][2].artifacts.push(artifact);
    game.artifacts.push(artifact);
    await pickUpArtifacts(game, 1, body.id, [artifact.id]);
    expect(artifact.carriedBy).toBe(body.id);
    expect(grantWard(body, 1, game)).toBe(1);
    expect(grantUnitStealth(game, body)).toBe(true);
    game.decks[1].spellbook = [form];

    await shapeshiftFromHand(game, 2, 2);

    expect(body).toMatchObject({ name: form.name, id: 'servants-in-realm', player: 1, damage: 1,
      carrying: [artifact.id], stealth: false });
    expect(wardCount(body)).toBe(0);
    expect(game.banished[1]).toEqual([old]);
    expect(game.artifacts).toEqual([artifact]);
    expect(artifact.carriedBy).toBe(body.id);
    expect(getArtifactCurrentPosition(game, artifact)).toMatchObject({ x: body.x, y: body.y, region: body.region, carrier: body });
  });
});
