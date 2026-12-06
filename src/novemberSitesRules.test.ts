import { describe, expect, it, vi } from 'vitest';
import {
  activateTrapSite, availableMana, forcePlaceSite, startGameForTest, swapSitesForLandslide, threshold,
  type Artifact, type Card, type Game, type Token,
} from './App';

function setup(): Game {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({ id, kind: 'Avatar', name: 'Sorcerer', element: 'Earth', power: 1, life: 20, code: 'SORCERER' });
  const game = startGameForTest({ avatars: { 1: { card: avatar('a1') }, 2: { card: avatar('a2') } }, decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } } });
  game.turn = 1; game.turnNumber = 1; game.phase = 'Main';
  (game as any)._cpuPlayerIds = [];
  game.firstTurnSiteLock[1] = false;
  for (let y = 0; y < game.height; y++) for (let x = 0; x < game.width; x++) {
    game.board[y][x].site = { id: `s-${x}-${y}`, type: 'Site', name: 'Plain', controller: 1, elements: [], isWater: false };
  }
  return game;
}

function unit(game: Game, name: string, x: number, y: number, changes: Partial<Token> = {}): Token {
  const result: Token = { id: name, kind: 'Token', name, element: 'Earth', player: 1, x, y, region: 'surface', power: 8, atk: 8, def: 8, damage: 0, tapped: false, summonedThisTurn: false, carrying: [], ...changes };
  (result as any)._srcCard = { id: `${name}-card`, kind: 'Unit', name, element: 'Earth', cost: 1, threshold: {}, power: 8, text: '' };
  game.board[y][x].units.push(result);
  return result;
}

function equalizer(game: Game, name: 'Scoria' | 'Tundra', x = 2, y = 2): void {
  forcePlaceSite(game, 1, x, y, { id: `${name}-card-${x}-${y}`, kind: 'Site', name, elements: [], text: name === 'Scoria' ? 'Your (E) and (F) are equal to the higher of the two.' : 'Your (A) and (W) are equal to the higher of the two.', rarity: 'Elite' });
}

function landslide(game: Game): void {
  forcePlaceSite(game, 1, 2, 2, { id: 'landslide-card', kind: 'Site', name: 'Landslide', elements: ['Earth'], rarity: 'Ordinary', text: 'Trap (2) → Swap this site with another adjacent site.' });
}

describe('Scoria and Tundra affinity replacement', () => {
  it.each(['Scoria', 'Tundra'] as const)('%s produces no affinity on its own', name => {
    const game = setup(); equalizer(game, name);
    expect(threshold(game, 1)).toEqual({});
  });

  it('equalizes Earth and Fire after all site, artifact, unit, temporary, and Elementalist sources', () => {
    const game = setup(); equalizer(game, 'Scoria');
    game.board[0][0].site!.elements = ['Earth'];
    const bearer = unit(game, 'Core Bearer', 0, 1);
    const ruby: Artifact = { id: 'ruby', kind: 'Artifact', name: 'Ruby Core', owner: 1, player: 1, x: 0, y: 1, region: 'surface', carriedBy: bearer.id };
    game.artifacts.push(ruby); bearer.carrying.push(ruby.id);
    unit(game, 'Threshold Minion', 0, 2, { provides: ['Fire'] });
    (game as any)._tempThreshold = { 1: { Fire: 1 } };
    (game as any)._elemBonus = { 1: { E: 1 } };
    expect(threshold(game, 1)).toEqual({ Earth: 3, Fire: 3 });
    equalizer(game, 'Scoria', 3, 2);
    expect(threshold(game, 1)).toEqual({ Earth: 3, Fire: 3 });
  });

  it('equalizes Air and Water without changing the other elements', () => {
    const game = setup(); equalizer(game, 'Tundra');
    (game as any)._tempThreshold = { 1: { Air: 1, Water: 4, Earth: 2, Fire: 3 } };
    expect(threshold(game, 1)).toEqual({ Air: 4, Water: 4, Earth: 2, Fire: 3 });
  });

  it.each(['silence', 'control'] as const)('stops equalizing after %s changes', scenario => {
    const game = setup(); equalizer(game, 'Scoria');
    (game as any)._tempThreshold = { 1: { Fire: 3 } };
    if (scenario === 'silence') (game as any)._leadworksSilence = [{ x: 2, y: 2, expiresOnPid: 2 }];
    else game.board[2][2].site!.controller = 2;
    expect(threshold(game, 1)).toEqual({ Fire: 3 });
  });
});

describe('Landslide swaps sites without moving the cards carried by them', () => {
  it('pays two once and carries actual sites, normal units, loose/carried artifacts, and single-site auras', async () => {
    const game = setup(); landslide(game);
    const source = game.board[2][2].site!;
    const target = game.board[2][3].site!;
    const a = unit(game, 'Surface Unit', 2, 2);
    const b = unit(game, 'Burrowed Unit', 3, 2, { region: 'underground', burrowing: true });
    const carried: Artifact = { id: 'carried', kind: 'Artifact', name: 'Lance', owner: 1, player: 1, x: 2, y: 2, region: 'surface', carriedBy: a.id };
    const loose: Artifact = { id: 'loose', kind: 'Artifact', name: 'Onyx Core', owner: 1, player: 1, x: 3, y: 2, region: 'underground', carriedBy: null };
    game.artifacts.push(carried, loose); a.carrying.push(carried.id); game.board[2][3].artifacts.push(loose);
    game.auras.push({ id: 'single', kind: 'Aura', name: 'Single', player: 1, cost: 1, threshold: {}, element: 'Earth', shape: 'single', anchor: { x: 2, y: 2 } });
    game.board[2][2].auraIds.push('single');
    const mana = availableMana(game, 1);
    expect(await activateTrapSite(game, 1, 2, 2, { targetX: 3, targetY: 2 })).toBe(true);
    expect(availableMana(game, 1)).toBe(mana - 2);
    expect(game.board[2][3].site).toBe(source); expect(game.board[2][2].site).toBe(target);
    expect(source.trap!.faceDown).toBe(false);
    expect(game.board[2][3].units).toContain(a); expect(game.board[2][2].units).toContain(b);
    expect([a.x, a.y, b.x, b.y]).toEqual([3, 2, 2, 2]);
    expect([carried.x, carried.y, loose.x, loose.y]).toEqual([3, 2, 2, 2]);
    expect(game.board[2][2].artifacts).toContain(loose);
    expect(game.auras[0].anchor).toEqual({ x: 3, y: 2 });
    expect(game.board[2][3].auraIds).toContain('single');
    expect((game as any)._pendingTrapActivation).toBeUndefined();
  });

  it('does not trigger movement/departure/entry abilities, and leaves oversized units and spanning auras fixed', () => {
    const game = setup(); landslide(game);
    const slug = unit(game, 'Slag Slug', 2, 2);
    const companion = unit(game, 'Companion', 2, 2);
    const giant = unit(game, 'Oversized', 2, 2, { size2x2: true });
    const druid = game.avatars[2]; druid.name = 'Druid'; druid.x = 2; druid.y = 2; (druid as any)._flipped = true;
    game.board[2][3].site!.controller = 2;
    game.auras.push({ id: 'spanning', kind: 'Aura', name: 'Spanning', player: 1, cost: 1, threshold: {}, element: 'Earth', shape: '2x2', anchor: { x: 2, y: 2 } });
    expect(swapSitesForLandslide(game, 2, 2, 3, 2)).toBe(true);
    expect(slug.x).toBe(3); expect(companion.x).toBe(3);
    expect(slug.damage).toBe(0); expect(companion.damage).toBe(0); expect(giant.damage).toBe(0);
    expect(giant.x).toBe(2); expect(game.board[2][2].units).toContain(giant);
    expect(game.auras[0].anchor).toEqual({ x: 2, y: 2 });
    expect(game.log.some(line => /Slag Slug leaves|awakened realm/.test(line))).toBe(false);
  });

  it('can swap with Rubble and does not target a Warded site', async () => {
    const game = setup(); landslide(game);
    const rubble = game.board[2][3].site!;
    rubble.name = 'Rubble'; rubble.rubble = true; rubble.controller = 2;
    (rubble as any)._ward = 1;
    expect(await activateTrapSite(game, 1, 2, 2, { targetX: 3, targetY: 2 })).toBe(true);
    expect(game.board[2][2].site).toBe(rubble);
    expect((rubble as any)._ward).toBe(1);
  });

  it.each(['bedrock', 'void', 'same-site', 'diagonal'] as const)('rejects an invalid %s destination without spending or revealing', async scenario => {
    const game = setup(); landslide(game);
    let x = 3, y = 2;
    if (scenario === 'bedrock') { game.board[y][x].site!.name = 'Bedrock'; (game.board[y][x].site as any).bedrock = true; }
    if (scenario === 'void') game.board[y][x].site = null;
    if (scenario === 'same-site') x = 2;
    if (scenario === 'diagonal') y = 1;
    const mana = availableMana(game, 1);
    expect(await activateTrapSite(game, 1, 2, 2, { targetX: x, targetY: y })).toBe(false);
    expect(availableMana(game, 1)).toBe(mana);
    expect(game.board[2][2].site!.trap!.faceDown).toBe(true);
  });

  it.each(['cancel', 'replacement', 'bedrock', 'mana', 'source-silence'] as const)('revalidates %s before paying for an asynchronous choice', async scenario => {
    const game = setup(); landslide(game);
    const mana = availableMana(game, 1);
    const choose = vi.fn(async () => {
      if (scenario === 'cancel') return null;
      if (scenario === 'replacement') game.board[2][3].site = { ...game.board[2][3].site!, id: 'replacement' };
      if (scenario === 'bedrock') game.board[2][3].site!.name = 'Bedrock';
      if (scenario === 'mana') (game as any)._manaTally.spent[1] = mana;
      if (scenario === 'source-silence') (game as any)._leadworksSilence = [{ x: 2, y: 2, expiresOnPid: 2 }];
      return { x: 3, y: 2 };
    });
    expect(await activateTrapSite(game, 1, 2, 2, { chooseOne: choose as any })).toBe(false);
    expect(choose).toHaveBeenCalledOnce();
    expect(game.board[2][2].site!.trap!.faceDown).toBe(true);
    if (scenario !== 'mana') expect(availableMana(game, 1)).toBe(mana);
    expect((game as any)._pendingTrapActivation).toBeUndefined();
  });
});
