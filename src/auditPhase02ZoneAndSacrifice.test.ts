import { describe, expect, it, vi } from 'vitest';
import {
  activateClairvoyant, availableMana, beginCastFromHand, beginTurnForTest, grantWard,
  handleUnitSummoned, resolvePendingPlayOnCell, startGameForTest,
  withModalQueueForTest, type Artifact, type Card, type Game, type Token,
} from './App';
import { runSpell } from './abilities/spells';

const spell = (name: string): Extract<Card, { kind: 'Spell' }> => ({
  kind: 'Spell', id: name, name, threshold: {}, element: 'Earth', cost: 1,
});

function realm() {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
    id, kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', life: 20, power: 1, element: 'Earth',
  });
  const g = startGameForTest({
    avatars: { 1: { card: avatar('p1') }, 2: { card: avatar('p2') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  g.phase = 'Main';
  g.turn = 1;
  g.turnNumber = 3;
  const physical: Extract<Card, { kind: 'Site' }> = {
    kind: 'Site', name: 'Test Fortress', id: 'original-site-card', elements: ['Earth'],
  };
  const cell = g.board[1][1];
  cell.site = {
    type: 'Site', name: physical.name, rarity: 'Elite', id: 'fortress-in-realm', isWater: false,
    elements: ['Earth'], controller: 2, ...{ _ownerPid: 2, _srcCard: physical },
  };
  return { g, cell, physical };
}

const minion = (g: Game, name: string, opts: Partial<Token> = {}) => {
  const card: Extract<Card, { kind: 'Unit' }> = {
    kind: 'Unit', name, id: `${name}-card`, threshold: {}, element: 'Earth', cost: 1, power: 2, spellcaster: undefined,
  };
  const token: Token & { _srcCard: typeof card } = {
    kind: 'Token', id: name, name, x: 1, y: 1, region: 'surface', player: 1, damage: 0,
    tapped: false, carrying: [], power: 2, element: 'Earth', ...opts, _srcCard: card,
  };
  g.board[1][1].units.push(token);
  return token;
};

describe('Phase 2: sacrifice, territory and private deck ordering', () => {
  it('Cave-In forces a region change rather than tapping or dealing damage', async () => {
    const { g, cell } = realm();
    const troll = minion(g, 'Cave Trolls', { burrowing: true });
    const turtle = minion(g, 'Tufted Turtles');
    grantWard(turtle, 1, g);
    const below = minion(g, 'Already below', { region: 'underground', burrowing: true });
    const art: Artifact = {
      id: 'loose', kind: 'Artifact', name: 'Test Relic', owner: 1, player: 1,
      x: 1, y: 1, region: 'surface', carriedBy: null,
    };
    g.artifacts.push(art);
    cell.artifacts.push(art);
    expect(await runSpell(g, 1, { name: 'Cave-In', spellCode: 'CAVE_IN' }, { kind: 'click', x: 1, y: 1 })).toBe(true);
    expect(troll).toMatchObject({ region: 'underground', damage: 0, tapped: false });
    expect(cell.units).not.toContain(turtle);
    expect(cell.units).toContain(below);
    expect(art.region).toBe('underground');
  });

  it('Cave-In cannot be announced or spent on a water site', async () => {
    const { g, cell } = realm();
    cell.site!.isWater = true;
    g.firstTurnSiteLock = { 1: false, 2: false };
    const own = g.board[g.avatars[1].y!][g.avatars[1].x!];
    own.site = { type: 'Site', name: 'Land', id: 'land', isWater: false, elements: ['Earth'], controller: 1 };
    const card = { ...spell('Cave-In'), spellCode: 'CAVE_IN' };
    g.handSpells[1] = [card];
    const mana = availableMana(g, 1);
    await withModalQueueForTest(req => { throw new Error(`Invalid target reached ${req.title}`); }, async () => {
      await beginCastFromHand(g, 1, card.id);
      await resolvePendingPlayOnCell(g, 1, 1);
    });
    expect(g.handSpells[1]).toEqual([card]);
    expect(availableMana(g, 1)).toBe(mana);
    expect(g.log).toContain('Cave-In must target a legal land site.');
  });

  it('Castle’s Ablaze waits for its controller and burns the original card without damaging Avatars', () => {
    const { g, cell, physical } = realm();
    const victim = minion(g, 'Surface minion', { player: 2 });
    const warded = minion(g, 'Warded minion', { player: 2 });
    grantWard(warded, 2, g);
    const below = minion(g, 'Burrowing minion', { player: 2, region: 'underground', burrowing: true });
    const avatar = g.avatars[2];
    g.board[avatar.y!][avatar.x!].units = g.board[avatar.y!][avatar.x!].units.filter(u => u !== avatar);
    Object.assign(avatar, { x: 1, y: 1, region: 'surface' });
    cell.units.push(avatar);
    const life = avatar.life;
    const id = 'ablaze';
    g.auras.push({ id, kind: 'Aura', name: "Castle's Ablaze!", player: 1, anchor: { x: 1, y: 1 }, shape: 'single', threshold: {}, cost: 4, element: 'Fire' });
    cell.auraIds = [id];
    g.turn = 2;
    beginTurnForTest(g);
    expect(cell.site?.name).toBe('Test Fortress');
    expect(cell.units).toContain(victim);
    g.turn = 1;
    beginTurnForTest(g);
    expect(cell.site?.rubble).toBe(true);
    expect(g.cemetery[2]).toContainEqual(physical);
    expect(cell.units).not.toContain(victim);
    expect(g.unitsDiedThisTurn[2]).toContainEqual(victim._srcCard);
    expect(cell.units).toEqual(expect.arrayContaining([avatar, warded, below]));
    expect(avatar.life).toBe(life);
    expect(g.auras).toEqual([]);
    expect(cell.auraIds).toEqual([]);
  });

  it.each([true, false])('Cauldron Crones can sacrifice a Warded same-region minion or decline (%s)', async accept => {
    const { g, cell } = realm();
    const crones = minion(g, 'Cauldron Crones');
    const turtle = minion(g, 'Tufted Turtles');
    const decoy = minion(g, 'Underground decoy', { region: 'underground' });
    grantWard(turtle, 1, g);
    const reward = spell('Reward spell');
    g.decks[1].spellbook = [reward];
    await withModalQueueForTest(req => {
      expect(req.kind).toBe('confirm');
      if (req.kind === 'confirm') req.resolve(accept);
    }, async () => {
      handleUnitSummoned(g, 1, crones, crones._srcCard);
      if (accept) await vi.waitFor(() => expect(g.handSpells[1]).toContain(reward));
    });
    expect(cell.units.includes(turtle)).toBe(!accept);
    expect(cell.units).toContain(decoy);
    expect(g.decks[1].spellbook.includes(reward)).toBe(!accept);
  });

  it.each(['top', 'bottom'] as const)('Clairvoyant may put the privately viewed spell on %s once per turn', async position => {
    const { g, cell } = realm();
    const source = minion(g, 'Clairvoyant');
    const dead = minion(g, 'Dead minion')._srcCard;
    cell.units.pop();
    g.cemetery[2].push(dead);
    const first = spell('Hidden top');
    const next = spell('Hidden second');
    g.decks[1].spellbook = [first, next];
    await withModalQueueForTest(req => {
      expect(req.kind).toBe('single');
      if (req.kind === 'single') {
        expect(req.message).toContain(first.name);
        req.resolve(position);
      }
    }, async () => expect(await activateClairvoyant(g, 1, source.id)).toBe(true));
    expect(g.cemetery[2]).toEqual([]);
    expect(g.banished[2]).toEqual([dead]);
    expect(g.decks[1].spellbook).toEqual(position === 'top' ? [first, next] : [next, first]);
    expect(g.handSpells[1]).toEqual([]);
    expect(g.log.join(' ')).not.toContain(first.name);
    expect(await activateClairvoyant(g, 1, source.id)).toBe(false);
  });
});
