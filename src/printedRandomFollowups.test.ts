import { describe, expect, it, vi } from 'vitest';
import {
  handleUnitSummoned, pickUpArtifacts, processRandomMinionStartChoices, startGameForTest, withModalQueueForTest,
  type Artifact, type Card, type Game, type Token,
} from './App';

function setup() {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> =>
    ({ id, kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', element: 'Air', life: 20, power: 1 });
  const game = startGameForTest({
    avatars: { 1: { card: avatar('p1') }, 2: { card: avatar('p2') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  game.turn = 1; game.turnNumber = 3; game.phase = 'Main';
  for (let y = 0; y < game.height; y++) for (let x = 0; x < game.width; x++) {
    game.board[y][x].site = { id: `site-${x}-${y}`, type: 'Site', name: 'Plain', controller: 1, elements: ['Air'], isWater: false };
  }
  const bearer = game.avatars[1];
  game.artifacts.push({ id: 'kythera', name: 'Kythera Mechanism', kind: 'Artifact', owner: 1, player: 1,
    x: bearer.x, y: bearer.y, region: bearer.region, carriedBy: bearer.id });
  bearer.carrying.push('kythera');
  return game;
}

function body(game: Game, name: string, player: 1 | 2, x: number, y: number) {
  const card: Extract<Card, { kind: 'Unit' }> = { id: `card-${name}`, kind: 'Unit', name, element: 'Air', power: 10,
    cost: 1, spellcaster: false, threshold: {} };
  const token: Token = { ...card, id: name, kind: 'Token', player, x, y, region: 'surface',
    tapped: false, summonedThisTurn: false, carrying: [], damage: 0 };
  game.board[y][x].units.push(token);
  return { card, token };
}
function hiddenSpell(name: string): Extract<Card, { kind: 'Spell' }> {
  return { id: name, name, kind: 'Spell', element: 'Air', cost: 1, threshold: {} };
}
function promptQueue() {
  const requests: Array<{ title: string; choices: Array<{ label: string; value: unknown }>; reply: (choice: unknown) => void }> = [];
  return {
    requests,
    run: <T>(test: () => Promise<T>) => withModalQueueForTest(request => {
      if (request.kind === 'single') requests.push({ title: request.title, choices: request.options, reply: request.resolve });
      // Crave Golem now makes a real attack; this test isolates the random roll.
      else if (request.kind === 'confirm' && request.title === 'Defend') request.resolve(false);
    }, test),
  };
}

describe('Kythera replacement at the original roll', () => {
  it('Pith Imp waits and presents only backs for the hidden spell hand', async () => {
    const game = setup();
    game.handSpells[2] = [hiddenSpell('First secret'), hiddenSpell('Second secret')];
    const { card, token } = body(game, 'Pith Imp', 1, 1, 1);
    const queue = promptQueue();
    await queue.run(async () => {
      const pending = handleUnitSummoned(game, 1, token, card);
      expect(game.handSpells[2]).toHaveLength(2);
      expect(queue.requests[0].choices.map(choice => choice.label)).toEqual(['Spell back 1', 'Spell back 2']);
      queue.requests[0].reply(1);
      await pending;
      expect(game.handSpells[2].map(entry => entry.id)).toEqual(['First secret']);
      expect(token).toHaveProperty('_pithImpStolen.card.id', 'Second secret');
    });
  });

  it('Ribble Boggart and Crave Golem wait for each separate start-of-turn choice', async () => {
    const game = setup();
    const { token: boggart } = body(game, 'Ribble Boggart', 1, 1, 1);
    const { token: victim } = body(game, 'Neighbor', 2, 2, 1);
    const golem: Artifact = { id: 'golem', name: 'Crave Golem', kind: 'Artifact',
      owner: 1, player: 1, x: 1, y: 1, region: 'surface', carriedBy: null };
    game.artifacts.push(golem);
    game.board[1][1].artifacts.push(golem);
    const queue = promptQueue();
    await queue.run(async () => {
      const pending = processRandomMinionStartChoices(game, 1);
      expect(queue.requests).toHaveLength(1);
      expect(boggart).not.toHaveProperty('_boggartTempPower');
      expect(victim.damage).toBe(0);
      queue.requests[0].reply(3);
      await vi.waitFor(() => expect(queue.requests).toHaveLength(2));
      expect(boggart).toHaveProperty('_boggartTempPower', 3);
      expect(victim.damage).toBe(0);
      const target = queue.requests[1].choices.find(choice => choice.label.startsWith('Neighbor'))!;
      queue.requests[1].reply(target.value);
      await pending;
      expect(victim.damage).toBe(3);
      expect(boggart.damage).toBe(0);
    });
  });

  it('13 Treasures includes void in a mixed realm and teleports only after the current choice', async () => {
    const game = setup();
    const bearer = game.avatars[1];
    const treasures: Artifact = { id: 'treasures', name: '13 Treasures of Britain', kind: 'Artifact',
      owner: 1, player: 1, x: bearer.x, y: bearer.y, region: bearer.region, carriedBy: null };
    game.artifacts.push(treasures);
    game.board[bearer.y][bearer.x].artifacts.push(treasures);
    game.board[0][0].site = null;
    game.decks[1].spellbook = [hiddenSpell('Not drawn')];
    game.decks[1].atlas = [{ id: 'drawn-site', name: 'Chosen Atlas card', kind: 'Site', elements: ['Earth'] }];
    const queue = promptQueue();
    await queue.run(async () => {
      const pending = pickUpArtifacts(game, 1, bearer.id);
      expect(treasures.x).toBe(bearer.x);
      expect(queue.requests[0].choices.map(choice => choice.label)).toEqual(['Draw from Spellbook', 'Draw from Atlas']);
      queue.requests[0].reply(1);
      await vi.waitFor(() => expect(queue.requests).toHaveLength(2));
      expect(queue.requests[1].choices[0].label).toContain('[void]');
      queue.requests[1].reply(0);
      await pending;
      expect(game.board[0][0].artifacts).toContain(treasures);
      expect(treasures).toMatchObject({ x: 0, y: 0, region: 'void' });
      expect(game.handAtlas[1].map(card => card.id)).toEqual(['drawn-site']);
      expect(game.handSpells[1]).toHaveLength(0);
    });
  });
});
