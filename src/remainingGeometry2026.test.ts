import { describe, expect, it, vi } from 'vitest';
import {
  activateTrapSite, availableMana, beginTurnForTest, chooseWhenThePeaksFell, forcePlaceSite,
  geometrySlidePath, isMinionDisabledHere, polarShiftMoves, resolvePolarShift, resolveSlide,
  resolveSnowWaves, resolveTerraform, snowSurfacePath, startGameForTest,
  type Artifact, type Card, type Game, type Token,
} from './App';
import { runSpell } from './abilities/spells';
import release from './data/releasedCards.json';
import { mapRowToCard } from './App';

function setup(): Game {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({ id, kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', element: 'Air', life: 20, power: 1 });
  const game = startGameForTest({ avatars: { 1: { card: avatar('a1') }, 2: { card: avatar('a2') } }, decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } } });
  game.turn = 1; game.turnNumber = 1; game.phase = 'Main'; game.firstTurnSiteLock = { 1: false, 2: false };
  (game as any)._cpuPlayerIds = [1, 2];
  (game as any)._lastCasterId = 'AVATAR';
  for (let y = 0; y < game.height; y++) for (let x = 0; x < game.width; x++) game.board[y][x].site = { id: `site-${x}-${y}`, type: 'Site', name: 'Plain', controller: 1, elements: ['Air'], isWater: false };
  return game;
}

function unit(game: Game, name: string, x: number, y: number, changes: Partial<Token> = {}): Token {
  const token: Token = { id: `${name}-${game.board.flat().flatMap(cell => cell.units).length}`, kind: 'Token', name, element: 'Air', player: 2, x, y, region: 'surface', power: 20, atk: 20, def: 20, damage: 0, tapped: false, carrying: [], summonedThisTurn: false, ...changes };
  (token as any)._srcCard = { id: `${token.id}-card`, kind: 'Unit', name, element: 'Air', cost: 1, threshold: {}, power: token.power, atk: token.atk, def: token.def, text: '' };
  game.board[y][x].units.push(token); return token;
}

const siteCard = (id: string, name = 'Replacement'): Extract<Card, { kind: 'Site' }> => ({ id, kind: 'Site', name, elements: ['Air'] });
function art(game: Game, name: string, x: number, y: number, region: Artifact['region'] = 'surface', carrier?: Token): Artifact {
  const artifact: Artifact = { id: name, kind: 'Artifact', name, owner: 1, player: 1, x, y, region, carriedBy: carrier?.id ?? null };
  game.artifacts.push(artifact); if (carrier) carrier.carrying.push(artifact.id); else game.board[y][x].artifacts.push(artifact); return artifact;
}
function giveCantrip(game: Game): void { game.decks[1].spellbook.push({ id: 'cantrip', kind: 'Spell', name: 'Cantrip', element: 'Air', cost: 1, threshold: {} }); }
function hummocks(game: Game, x: number, y: number): void {
  const source = game.board[y][x].site!;
  source.name = 'Humming Hummocks'; source.controller = 1;
  (game as any)._hummingHummocksEffects = [{ sourceSiteId: source.id, x, y, pid: 1, appliedTurn: game.turnNumber, subsurface: 'underground' }];
}

describe('Slide: cardinal forced movement and cantrip', () => {
  it('slides an ally through each site to the edge, including normal movement triggers and carried artifacts', () => {
    const game = setup(); giveCantrip(game);
    const ally = unit(game, 'Slag Slug', 2, 3, { player: 1 });
    const witness = unit(game, 'Departure Witness', 2, 3, { player: 1 });
    const carried = art(game, 'Carried Trinket', 2, 3, 'surface', ally);
    expect(resolveSlide(game, 1, ally.id, 'N')).toBe(true);
    expect([ally.x, ally.y, ally.region]).toEqual([2, 0, 'surface']);
    expect([carried.x, carried.y]).toEqual([2, 0]);
    expect(game.handSpells[1].map(card => card.id)).toContain('cantrip');
    expect(witness.damage).toBe(2);
  });
  it('can slide a disabled enemy but not an active enemy, and stops before the void', () => {
    const game = setup(); giveCantrip(game);
    const enemy = unit(game, 'Enemy', 1, 2);
    expect(resolveSlide(game, 1, enemy.id, 'N')).toBe(false);
    (enemy as any)._frozenHorrorDisabledUntilPid = 1;
    game.board[0][1].site = null;
    expect(resolveSlide(game, 1, enemy.id, 'N')).toBe(true);
    expect(enemy.y).toBe(1);
    expect(isMinionDisabledHere(game, enemy)).toBe(true);
  });
  it('does not cross subsurface terrain boundaries or a Perilous Bridge', () => {
    const game = setup();
    const burrower = unit(game, 'Burrower', 1, 2, { player: 1, region: 'underground', burrowing: true });
    game.board[1][1].site!.isWater = true;
    expect(geometrySlidePath(game, burrower, 'N')).toEqual([]);
    const walker = unit(game, 'Walker', 2, 2, { player: 1 });
    game.board[2][2].site!.name = 'Perilous Bridge';
    expect(geometrySlidePath(game, walker, 'N')).toEqual([]);
  });
  it('resolves via the registered spell and uses a finite CPU direction choice', async () => {
    const game = setup(); giveCantrip(game);
    const ally = unit(game, 'Ally', 1, 2, { player: 1 });
    expect(await runSpell(game, 1, { name: 'Slide' }, { kind: 'click', x: 1, y: 2 })).toBe(true);
    expect(game.handSpells[1].map(card => card.id)).toContain('cantrip');
    expect(ally.region).toBe('surface');
  });
  it('keeps an oversized footprint inside the realm and does not tunnel through Gnome Hollows', () => {
    const game = setup();
    const giant = unit(game, 'Oversized', 2, 1, { player: 1, size2x2: true });
    expect(geometrySlidePath(game, giant, 'E')).toEqual([{ x: 3, y: 1 }]);
    const walker = unit(game, 'Large Walker', 1, 2, { player: 1, power: 4, atk: 4, def: 4 });
    game.board[1][1].site!.name = 'Gnome Hollows';
    expect(geometrySlidePath(game, walker, 'N')).toEqual([]);
    expect(resolveSlide(game, 1, walker.id, 'N')).toBe(true);
    expect(walker.y).toBe(2);
  });
});

describe('Avalanche snow flow', () => {
  it('pays the Trap cost once, disables at pickup, carries surface units forward and leaves subsurface untouched', async () => {
    const game = setup();
    const card = mapRowToCard(release.cards.find(entry => entry.definition.name === 'Avalanche')!.definition as any) as Extract<Card, { kind: 'Site' }>;
    forcePlaceSite(game, 1, 1, 3, card);
    const a = unit(game, 'Starting Unit', 1, 3);
    const b = unit(game, 'Picked Up', 1, 1);
    const below = unit(game, 'Below', 1, 2, { region: 'underground', burrowing: true });
    const mana = availableMana(game, 1);
    expect(await activateTrapSite(game, 1, 1, 3)).toBe(true);
    expect(availableMana(game, 1)).toBe(mana - 2);
    expect(game.board[3][1].site!.trap!.faceDown).toBe(false);
    expect(a.y).toBe(0); expect(b.y).toBe(0);
    expect(isMinionDisabledHere(game, a)).toBe(true); expect(isMinionDisabledHere(game, b)).toBe(true);
    expect(below.y).toBe(2); expect(isMinionDisabledHere(game, below)).toBe(false);
  });
  it('disables units even if snow has no travel, and disabling removes Airborne before crossing a bridge', () => {
    const game = setup();
    const immobileSnow = unit(game, 'At Front', 1, 0);
    resolveSnowWaves(game, 1, [{ x: 1, y: 0 }], 'Avalanche');
    expect(isMinionDisabledHere(game, immobileSnow)).toBe(true);
    const flyer = unit(game, 'Flyer', 2, 2, { airborne: true });
    game.board[2][2].site!.name = 'Perilous Bridge';
    resolveSnowWaves(game, 1, [{ x: 2, y: 2 }], 'Avalanche');
    expect(flyer.y).toBe(2);
    expect(isMinionDisabledHere(game, flyer)).toBe(true);
  });
  it('uses the activating player forward direction, preserves site immunity, and never wraps over an edge', () => {
    const game = setup();
    const protectedUnit = unit(game, 'Protected', 1, 1);
    art(game, 'Key to the City', 1, 1, 'surface', protectedUnit);
    const ordinary = unit(game, 'Ordinary', 1, 1);
    resolveSnowWaves(game, 2, [{ x: 1, y: 1 }], 'Avalanche', game.board[1][1].site!);
    expect(protectedUnit.y).toBe(1); expect(isMinionDisabledHere(game, protectedUnit)).toBe(false);
    expect(ordinary.y).toBe(3);
    expect(snowSurfacePath(game, 2, 1, 3)).toHaveLength(1);
  });
  it('does not disable or carry units protected from non-unit effects by Humming Hummocks', () => {
    const game = setup(); hummocks(game, 1, 1);
    const protectedUnit = unit(game, 'Protected Unit', 1, 2, { player: 1 });
    resolveSnowWaves(game, 1, [{ x: 1, y: 2 }], 'Avalanche', game.board[2][1].site!);
    expect(protectedUnit.y).toBe(2); expect(isMinionDisabledHere(game, protectedUnit)).toBe(false);
  });
});

describe('When the Peaks Fell snow resolution', () => {
  it('ignores zero-travel snow but includes units at the final stop of moving snow', () => {
    const game = setup();
    const target = unit(game, 'At Front', 1, 0);
    expect(resolveSnowWaves(game, 1, [{ x: 1, y: 0 }], 'When the Peaks Fell')).toBe(0);
    expect(target.damage).toBe(0); expect(isMinionDisabledHere(game, target)).toBe(false);
    expect(resolveSnowWaves(game, 1, [{ x: 1, y: 1 }], 'When the Peaks Fell')).toBe(1);
    expect(target.damage).toBe(3); expect(isMinionDisabledHere(game, target)).toBe(true);
  });
  it('only damages units that reach a snow stop and applies 3 once across overlapping origins', () => {
    const game = setup();
    const moving = unit(game, 'Moving', 1, 3);
    const anchored = unit(game, 'Talamh Dreig', 1, 2);
    resolveSnowWaves(game, 1, [{ x: 1, y: 3 }, { x: 1, y: 2 }, { x: 1, y: 1 }], 'When the Peaks Fell');
    expect(moving.y).toBe(0); expect(moving.damage).toBe(3);
    expect(anchored.y).toBe(2); expect(anchored.damage).toBe(0); expect(isMinionDisabledHere(game, anchored)).toBe(false);
  });
  it('applies damage and disable simultaneously, preserving prevention while suppressing Deathrites', () => {
    const game = setup();
    const leprechaun = unit(game, 'Kettletop Leprechaun', 1, 2, { power: 2, atk: 2, def: 2 });
    game.decks[2].atlas.push(siteCard('not-drawn'));
    resolveSnowWaves(game, 1, [{ x: 1, y: 2 }], 'When the Peaks Fell');
    expect(game.board[0][1].units).not.toContain(leprechaun);
    expect(game.handAtlas[2]).toHaveLength(0);
    const target = unit(game, 'Target', 3, 2);
    unit(game, 'Shield Maidens', 3, 2);
    resolveSnowWaves(game, 1, [{ x: 3, y: 2 }], 'When the Peaks Fell');
    expect(target.damage).toBe(2);
  });
  it('supports an empty choice, cancellation, and revalidation without mutating the board', async () => {
    const game = setup(); (game as any)._cpuPlayerIds = [];
    const target = unit(game, 'Target', 1, 2);
    expect(await chooseWhenThePeaksFell(game, 1, { chooseMany: (async () => []) as any })).toBe(true);
    expect(await chooseWhenThePeaksFell(game, 1, { chooseMany: (async () => null) as any })).toBe(false);
    const id = game.board[2][1].site!.id;
    const choose = vi.fn(async () => { game.board[2][1].site!.controller = 2; return [id]; });
    expect(await chooseWhenThePeaksFell(game, 1, { chooseMany: choose as any })).toBe(false);
    expect(target.y).toBe(2); expect(target.damage).toBe(0);
  });
  it('respects Gnome Hollows and immutable minions without granting false disabled status', () => {
    const game = setup();
    const blocked = unit(game, 'Blocked', 1, 2, { power: 4, atk: 4, def: 4 });
    game.board[1][1].site!.name = 'Gnome Hollows';
    const monks = unit(game, 'Monks of Kobalsa', 2, 2);
    resolveSnowWaves(game, 1, [{ x: 1, y: 2 }, { x: 2, y: 2 }], 'When the Peaks Fell');
    expect(blocked.y).toBe(2); expect(blocked.damage).toBe(0);
    expect(monks.y).toBe(0); expect(monks.damage).toBe(3); expect(isMinionDisabledHere(game, monks)).toBe(false);
  });
  it('lets Hummocks protection stop continued non-unit carrying without applying final damage or disable', () => {
    const game = setup(); hummocks(game, 1, 0);
    const moving = unit(game, 'Newly Protected', 1, 3, { player: 1 });
    resolveSnowWaves(game, 1, [{ x: 1, y: 3 }], 'When the Peaks Fell');
    expect(moving.y).toBe(1); expect(moving.damage).toBe(0); expect(isMinionDisabledHere(game, moving)).toBe(false);
  });
});

describe('Polar Shift site rotation', () => {
  it('wraps sites and normal cards without entry/departure triggers, leaving oversized and void cards fixed', () => {
    const game = setup(); giveCantrip(game);
    const original = game.board[0][1].site!;
    const slug = unit(game, 'Slag Slug', 1, 0, { player: 1 });
    const neighbor = unit(game, 'Neighbor', 1, 0, { player: 1 });
    const oversized = unit(game, 'Oversized', 3, 1, { size2x2: true });
    const voidUnit = unit(game, 'Void Unit', 4, 1, { region: 'void', voidwalk: true });
    const carried = art(game, 'Trinket', 1, 0, 'surface', slug);
    expect(resolvePolarShift(game, 1, 'N')).toBe(true);
    expect(game.board[3][1].site).toBe(original);
    expect(slug.y).toBe(3); expect(neighbor.y).toBe(3); expect(neighbor.damage).toBe(0);
    expect(carried.y).toBe(3); expect(oversized.y).toBe(1); expect(voidUnit.y).toBe(1);
    expect(game.log.some(line => /Slag Slug leaves/.test(line))).toBe(false);
    expect(game.handSpells[1].map(card => card.id)).toContain('cantrip');
  });
  it('pins Bedrock and every contiguous site behind it, but not sites separated by void', () => {
    const game = setup();
    const bedrock = game.board[1][1].site!; bedrock.name = 'Bedrock'; bedrock.bedrock = true;
    expect(polarShiftMoves(game, 'N').filter(move => move.x === 1)).toEqual([]);
    game.board[3][1].site = null;
    const moving = game.board[0][1].site!;
    expect(resolvePolarShift(game, 1, 'N')).toBe(true);
    expect(game.board[1][1].site).toBe(bedrock);
    expect(game.board[3][1].site).toBe(moving);
  });
  it('does not shift while Flat Realm Society is active, but still draws the spell', () => {
    const game = setup(); giveCantrip(game);
    unit(game, 'Flat Realm Society', 1, 1);
    const before = game.board.map(row => row.map(cell => cell.site?.id));
    expect(resolvePolarShift(game, 1, 'S')).toBe(true);
    expect(game.board.map(row => row.map(cell => cell.site?.id))).toEqual(before);
    expect(game.handSpells[1].map(card => card.id)).toContain('cantrip');
  });
  it('shifts Hummocks and its neighboring sites because protection only applies to units', () => {
    const game = setup(); hummocks(game, 2, 2);
    const hummocksSite = game.board[2][2].site!;
    const neighbor = game.board[3][2].site!;
    const movingSite = game.board[0][0].site!;
    resolvePolarShift(game, 1, 'N');
    expect(game.board[1][2].site).toBe(hummocksSite);
    expect(game.board[2][2].site).toBe(neighbor);
    expect(game.board[3][0].site).toBe(movingSite);
  });
  it('does not carry void cards with a site, but terrain appearing under them surfaces them without entry triggers', () => {
    const game = setup();
    game.board[1][1].site = null;
    const voidUnit = unit(game, 'Void Unit', 1, 1, { region: 'void', voidwalk: true });
    const voidArtifact = art(game, 'Void Trinket', 1, 1, 'void');
    const incoming = game.board[2][1].site!; incoming.name = 'Bottomless Pit';
    resolvePolarShift(game, 1, 'N');
    expect([voidUnit.x, voidUnit.y, voidUnit.region]).toEqual([1, 1, 'surface']);
    expect([voidArtifact.x, voidArtifact.y, voidArtifact.region]).toEqual([1, 1, 'surface']);
    expect(voidUnit.damage).toBe(0);
    expect(game.board[1][1].units).toContain(voidUnit);
  });
});

describe('Terraform atomic replacement', () => {
  it('replaces in caster column from own back row, using each controller Atlas top and preserving source ownership/identity', () => {
    const game = setup();
    const x = game.avatars[1].x;
    const originals = Array.from({ length: game.height }, (_, y) => siteCard(`original-${y}`));
    for (let y = 0; y < game.height; y++) { (game.board[y][x].site as any)._srcCard = originals[y]; (game.board[y][x].site as any)._ownerPid = y === 3 ? 2 : 1; }
    game.board[1][x].site!.controller = 2;
    game.decks[1].atlas = [siteCard('first'), siteCard('second'), siteCard('third')];
    game.decks[2].atlas = [siteCard('enemy-top')];
    const occupant = unit(game, 'Occupant', x, 2, { region: 'underground', burrowing: true });
    expect(resolveTerraform(game, 1)).toBe(true);
    expect((game.board[3][x].site as any)._srcCard.id).toBe('first');
    expect((game.board[2][x].site as any)._srcCard.id).toBe('second');
    expect((game.board[1][x].site as any)._srcCard.id).toBe('enemy-top');
    expect((game.board[0][x].site as any)._srcCard.id).toBe('third');
    expect(game.banished[2].map(card => card.id)).toContain('original-3');
    expect(game.board[2][x].units).toContain(occupant); expect(occupant.region).toBe('underground');
  });
  it('leaves original sites untouched when the Atlas has no replacement, and skips uncontrolled Rubble', () => {
    const game = setup();
    const original = game.board[2][1].site!;
    game.board[1][1].site!.rubble = true; game.board[1][1].site!.name = 'Rubble'; game.board[1][1].site!.controller = null;
    expect(resolveTerraform(game, 1, 1)).toBe(true);
    expect(game.board[2][1].site).toBe(original); expect(game.banished[1]).toHaveLength(0);
  });
  it('plays top-of-Atlas Traps face down without leaking their identity into the play log', () => {
    const game = setup();
    const trap = mapRowToCard(release.cards.find(entry => entry.definition.name === 'Avalanche')!.definition as any) as Extract<Card, { kind: 'Site' }>;
    game.decks[1].atlas = [trap];
    expect(resolveTerraform(game, 1, 1)).toBe(true);
    const placed = game.board[3][1].site!;
    expect(placed.trap?.faceDown).toBe(true); expect(placed.trap?.card?.id).toBe(trap.id);
    expect(placed.name).toBe('Spire');
    expect(game.log.some(line => /places Avalanche/.test(line))).toBe(false);
  });
  it('runs the replacement site Genesis normally and follows player 2 back-row order', () => {
    const game = setup();
    for (const row of game.board) row[1].site!.controller = 2;
    game.decks[2].atlas = [siteCard('first', 'Smoldering Hollow'), siteCard('second')];
    expect(resolveTerraform(game, 2, 1)).toBe(true);
    expect((game.board[0][1].site as any)._srcCard.id).toBe('first');
    expect((game.board[1][1].site as any)._srcCard.id).toBe('second');
    expect((game as any)._smolderingHollowEffects).toEqual(expect.arrayContaining([expect.objectContaining({ x: 1, y: 0 })]));
  });
  it('changes subsurface type with the new site without a movement event and resolves survival', () => {
    const game = setup();
    const burrower = unit(game, 'Burrower', 1, 3, { region: 'underground', burrowing: true });
    const swimmer = unit(game, 'Amphibious', 1, 3, { region: 'underground', burrowing: true, submerge: true });
    game.decks[1].atlas = [{ id: 'water-site', kind: 'Site', name: 'Pond', elements: ['Water'] }];
    resolveTerraform(game, 1, 1);
    expect(swimmer.region).toBe('underwater');
    expect(game.board[3][1].units).toContain(swimmer);
    expect(game.board[3][1].units).not.toContain(burrower);
    expect(game.cemetery[2].some(card => card.id === (burrower as any)._srcCard.id)).toBe(true);
  });
  it('replaces the back-row site first even when it is near Hummocks', () => {
    const game = setup(); hummocks(game, 1, 2);
    const originals = game.board.map(row => row[1].site);
    game.decks[1].atlas = [siteCard('top')];
    resolveTerraform(game, 1, 1);
    expect(game.board[3][1].site).toMatchObject({ _srcCard: { id: 'top' } });
    expect(game.decks[1].atlas).toHaveLength(0);
    expect(game.board[2][1].site).toBe(originals[2]);
    expect(game.board[1][1].site).toBe(originals[1]);
    expect(game.board[0][1].site).toBe(originals[0]);
  });
});
