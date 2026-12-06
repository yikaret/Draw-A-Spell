import { describe, expect, it } from 'vitest';
import { activateTrapSite, disarmTrapSite, forcePlaceSite, resetTrapSite, startGameForTest, type Card, type Token } from './App';
import { redactHiddenTraps, trapCost } from './rules/traps';

const makeGame = () => {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
    id, kind: 'Avatar', name: 'Sorcerer', element: 'Air', power: 1, life: 20, code: 'SORCERER',
  });
  const game = startGameForTest({
    avatars: { 1: { card: avatar('a1') }, 2: { card: avatar('a2') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  game.turn = 1;
  game.phase = 'Main';
  (game as any)._cpuPlayerIds = [1, 2];
  game.firstTurnSiteLock[1] = false;
  return game;
};
const spike: Extract<Card, { kind: 'Site' }> = {
  id: 'spike', kind: 'Site', name: 'Spike Trap', elements: ['Earth'], rarity: 'Ordinary',
  text: 'Trap ① → Deal 3 damage to a unit here.',
};
const target = (x = 1, y = 2, region: Token['region'] = 'surface'): Token => ({
  id: 'victim', kind: 'Token', name: 'Test Guard', player: 2, element: 'Earth', x, y, region,
  tapped: false, carrying: [], power: 5, atk: 5, def: 5, damage: 0,
});

describe('October 2026 Trap sites', () => {
  it('plays as an Ordinary draft site, preserves real identity only for its controller, and springs for its cost', async () => {
    const game = makeGame();
    forcePlaceSite(game, 1, 1, 2, spike);
    const site = game.board[2][1].site!;
    expect(site.name).toBe('Valley');
    expect(site.trap?.faceDown).toBe(true);
    expect((site as any)._srcCard.name).toBe('Valley');
    const otherView = structuredClone(game);
    redactHiddenTraps(otherView.board, 2);
    expect(JSON.stringify(otherView.board[2][1].site)).not.toContain('Spike Trap');
    expect(site.trap?.card?.name).toBe('Spike Trap');
    const victim = target();
    game.board[2][1].units.push(victim);
    expect(await activateTrapSite(game, 1, 1, 2, { targetId: victim.id })).toBe(true);
    expect(site.name).toBe('Spike Trap');
    expect(site.trap?.faceDown).toBe(false);
    expect(victim.damage).toBe(3);
    expect((game as any)._manaTally.spent[1]).toBe(1);
    expect(await activateTrapSite(game, 1, 1, 2, { targetId: victim.id })).toBe(false);
  });

  it('cannot spring on the enemy turn or while silenced and can affect a subsurface unit here', async () => {
    const game = makeGame();
    forcePlaceSite(game, 1, 1, 2, spike);
    const victim = target(1, 2, 'underground');
    victim.burrowing = true;
    game.board[2][1].units.push(victim);
    game.turn = 2;
    expect(await activateTrapSite(game, 1, 1, 2, { targetId: victim.id })).toBe(false);
    game.turn = 1;
    (game as any)._leadworksSilence = [{ x: 1, y: 2, expiresOnPid: 2 }];
    expect(await activateTrapSite(game, 1, 1, 2, { targetId: victim.id })).toBe(false);
    delete (game as any)._leadworksSilence;
    expect(await activateTrapSite(game, 1, 1, 2, { targetId: victim.id })).toBe(true);
    expect(victim.damage).toBe(3);
  });

  it('disarms without resolving, resets, and allows an effect to reactivate a revealed trap', async () => {
    const game = makeGame();
    forcePlaceSite(game, 1, 1, 2, spike);
    const victim = target();
    game.board[2][1].units.push(victim);
    expect(disarmTrapSite(game, 1, 2)).toBe(true);
    expect(victim.damage).toBe(0);
    expect(resetTrapSite(game, 1, 2)).toBe(true);
    expect(game.board[2][1].site?.name).toBe('Valley');
    expect(disarmTrapSite(game, 1, 2)).toBe(true);
    expect(await activateTrapSite(game, 1, 1, 2, { reactivate: true, targetId: victim.id })).toBe(true);
    expect(victim.damage).toBe(3);
  });

  it('parses printed and normalized Trap costs', () => {
    expect(trapCost('Trap ② → Shoot three projectiles.')).toBe(2);
    expect(trapCost('Trap (1) → Deal 3 damage.')).toBe(1);
    expect(trapCost('Sentinel Trap rotates clockwise.')).toBeNull();
  });

  it('resolves Volcanic Eruption after its reveal enables Atlantean Fate suppression and clears its pending lock', async () => {
    const game = makeGame();
    forcePlaceSite(game, 1, 1, 2, {
      id: 'eruption', kind: 'Site', name: 'Volcanic Eruption', elements: ['Fire'], rarity: 'Exceptional',
      text: 'Trap ② → Shoot three 1-damage projectiles in different cardinal directions.',
    });
    // An additional mana source pays the (2) activation.
    forcePlaceSite(game, 1, 2, 2, { id: 'valley', kind: 'Site', name: 'Valley', elements: ['Earth'] });
    const victim = target(2, 2);
    game.board[2][2].units.push(victim);
    game.auras.push({ id: 'fate', name: 'Atlantean Fate', player: 2, element: 'Water',
      anchor: { x: 0, y: 2 }, shape: '2x2', effect: { atlanteanFate: true } } as any);
    expect(await activateTrapSite(game, 1, 1, 2, { omitDirection: 'N' })).toBe(true);
    expect(victim.damage).toBe(1);
    expect(game.board[2][1].site?.trap?.faceDown).toBe(false);
    expect((game as any)._pendingTrapActivation).toBeUndefined();
    expect(game.log.filter(line => line.includes('Volcanic Eruption hits'))).toHaveLength(1);
  });
});
