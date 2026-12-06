import { describe, expect, it } from 'vitest';
import { placeSite, startGameForTest, tapAvatarForSite, type Artifact, type Card } from './App';

const henge: Extract<Card, { kind: 'Site' }> = {
  id: 'henge-in-hand', kind: 'Site', name: 'Leyline Henge', elements: [],
};
const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
  id, kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', element: 'Air', power: 1, life: 20,
});

type Neighbor = { dx: number; dy: number; controller?: 1 | 2; rubble?: boolean };

async function playHenge(neighbors: Neighbor[], options: { gardenOfEden?: boolean; magellan?: boolean } = {}) {
  const game = startGameForTest({
    avatars: { 1: { card: avatar('one') }, 2: { card: avatar('two') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  game.turn = 1;
  game.phase = 'Main';
  game.handAtlas[1].push(henge);
  game.decks[1].spellbook = [1, 2, 3].map(index => ({
    id: `spell-${index}`, name: 'Bless', kind: 'Spell', element: 'Earth', cost: 1, threshold: { Earth: 1 },
  }));
  const { x, y } = game.avatars[1];
  for (const { dx, dy, controller = 2, rubble = false } of neighbors) {
    game.board[y + dy][x + dx].site = {
      id: `henge-${dx},${dy}`, type: 'Site', name: henge.name, controller, rubble, elements: [], isWater: false,
    };
  }
  if (options.gardenOfEden) {
    game.board[0][0].site = {
      id: 'garden', type: 'Site', name: 'Garden of Eden', controller: 2, elements: ['Water'], isWater: true,
    };
  }
  if (options.magellan) {
    const globe: Artifact = { id: 'globe', kind: 'Artifact', name: 'Magellan Globe', owner: 1, player: 1,
      x: 0, y: 1, region: 'surface', carriedBy: null };
    game.artifacts.push(globe);
    game.board[1][0].artifacts.push(globe);
  }
  tapAvatarForSite(game, 1);
  await placeSite(game, 1, x, y);
  expect(game.board[y][x].site?.name).toBe(henge.name);
  expect(game.handAtlas[1]).toHaveLength(0);
  return game;
}

describe('Leyline Henge Genesis', () => {
  it.each([
    { label: 'itself', neighbors: [] },
    { label: 'a diagonal Henge', neighbors: [{ dx: 1, dy: -1 }] },
    { label: 'an edge-sharing Henge in rubble', neighbors: [{ dx: 0, dy: -1, rubble: true }] },
  ])('draws nothing for $label', async ({ neighbors }) => {
    const game = await playHenge(neighbors);
    expect(game.handSpells[1]).toHaveLength(0);
    expect(game.decks[1].spellbook).toHaveLength(3);
  });

  it('draws for each other standing Henge that shares an edge, regardless of its controller', async () => {
    const game = await playHenge([
      { dx: 0, dy: -1, controller: 2 }, { dx: 1, dy: 0, controller: 1 },
      { dx: 1, dy: -1 },
    ]);
    expect(game.handSpells[1].map(card => card.id)).toEqual(['spell-1', 'spell-2']);
    expect(game.handSpells[2]).toHaveLength(0);
  });

  it('reports the actual draw when Garden of Eden limits the effect', async () => {
    const game = await playHenge([{ dx: 0, dy: -1 }, { dx: 1, dy: 0 }], { gardenOfEden: true });
    expect(game.handSpells[1]).toHaveLength(1);
    expect(game.log).toContain('Leyline Henge — drew 1 spell(s).');
  });

  it('counts the shared edge through Magellan Globe once, without including diagonal copies', async () => {
    const game = await playHenge([{ dx: 0, dy: -3 }, { dx: 1, dy: -3 }], { magellan: true });
    expect(game.handSpells[1].map(card => card.id)).toEqual(['spell-1']);
  });
});
