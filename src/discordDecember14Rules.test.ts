import { describe, expect, it } from 'vitest';
import {
  activateAvatarSecondaryForTest, onArtifactConjured, refreshUnitArtifactPassives,
  resolveMoveAndAttack, settleTriggeredWork, startGameForTest,
  withLiveGameProviderForTest, withModalQueueForTest,
  type Artifact, type Card, type Game, type PlayerId, type Token,
} from './App';

const codes = { Sorcerer: 'SORCERER', Persecutor: 'PERSECUTOR', Sparkmage: 'SPARKMAGE' } as const;
function table(name: keyof typeof codes = 'Sorcerer') {
  const avatar = (id: string, name: keyof typeof codes): Extract<Card, { kind: 'Avatar' }> =>
    ({ id, name, code: codes[name], kind: 'Avatar', element: 'Air', power: 1, life: 20 });
  const g = startGameForTest({
    avatars: { 1: { card: avatar('one', name) }, 2: { card: avatar('two', 'Sorcerer') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  g.turnNumber = 5; g.turn = 1; g.phase = 'Main';
  g.board.forEach((row, y) => row.forEach((cell, x) => {
    cell.site = { id: 's' + x + y, name: 'Steppe', type: 'Site', controller: 1, elements: ['Air'], isWater: false };
  }));
  return g;
}

function minion(g: Game, x: number, y: number, player: PlayerId = 2) {
  const card: Extract<Card, { kind: 'Unit' }> = {
    id: 'card' + x + y, kind: 'Unit', name: 'Skeleton', element: 'Earth', threshold: {}, cost: 1,
    power: 6, spellcaster: false, subTypes: ['Undead'],
  };
  const unit: Token & { _srcCard: typeof card } = {
    ...card, id: 'unit' + x + y, kind: 'Token', x, y, player, region: 'surface',
    tapped: false, damage: 0, carrying: [], summonedThisTurn: false, _srcCard: card,
  };
  g.board[y][x].units.push(unit);
  return unit;
}

const activate = (g: Game, answer: Parameters<typeof withModalQueueForTest>[0]) =>
  withLiveGameProviderForTest(g, () => withModalQueueForTest(answer, () =>
    settleTriggeredWork(g, () => activateAvatarSecondaryForTest(g, 1))));

it.each([0, 1])('an Avatar at %i life can Dodge Roll out of a lethal attack', async life => {
  const g = table(), defender = g.avatars[2], attacker = minion(g, 2, 1, 1);
  Object.assign(defender, { life, deathsDoor: life === 0 });
  Object.assign(g.board[0][0].site!, { controller: 2, elements: ['Water', 'Water'], isWater: true });
  g.handSpells[2] = [{ id: 'roll', kind: 'Spell', name: 'Dodge Roll', element: 'Water', cost: 0, threshold: { Water: 2 } }];
  const origin = { x: defender.x, y: defender.y, region: defender.region };
  await withLiveGameProviderForTest(g, () => withModalQueueForTest(req => {
    if (req.kind === 'confirm') req.resolve(true);
    else if (req.kind === 'single' && req.title.startsWith('Dodge Roll')) req.resolve(req.options[0].value);
    else throw new Error(req.title);
  }, () => resolveMoveAndAttack(g, 1, attacker.id, origin, { preferredTargetUnitId: defender.id })));
  expect(defender).not.toMatchObject(origin);
  expect(defender.life).toBe(life);
  expect(g.handSpells[2]).toEqual([]);
  expect(g.cemetery[2].map(c => c.id)).toEqual(['roll']);
  expect(g.log.join(' ')).toContain('attack misses');
  expect(g.winner).toBeNull();
});

describe('Persecutor — closest Evil', () => {
  it.each(['around a hole', 'between two Evils'])('offers both equally short first steps %s', async layout => {
    const g = table('Persecutor');
    if (layout === 'around a hole') {
      minion(g, 2, 1); g.board[2][2].site = null;
    } else {
      minion(g, 1, 3); minion(g, 3, 3);
    }
    let offered: string[] = [];
    await activate(g, req => {
      if (req.kind !== 'single') throw new Error(req.title);
      if (req.title === 'Persecutor') return req.resolve('step');
      offered = req.options.map(o => o.label);
      req.resolve(req.options.find(o => o.label.includes('Tile 17'))?.value);
    });
    expect(offered.sort()).toEqual(['Tile 17 · surface', 'Tile 19 · surface']);
    expect(g.avatars[1]).toMatchObject({ x: 1, y: 3, _persecutorTurn: 5 });
  });

  it('ignores an isolated nearer Evil and spends nothing when no Evil is reachable', async () => {
    const g = table('Persecutor');
    minion(g, 2, 1);
    for (const [x, y] of [[1,1], [2,2], [3,1], [2,0]]) g.board[y][x].site = null;
    const step = () => activate(g, req => {
      if (req.kind !== 'single' || req.title !== 'Persecutor') throw new Error(req.title);
      req.resolve('step');
    });
    await step();
    expect(g.avatars[1]).toMatchObject({ x: 2, y: 3 });
    expect(g.avatars[1]).not.toHaveProperty('_persecutorTurn', 5);
    minion(g, 0, 2);
    await step();
    expect(g.avatars[1]).toMatchObject({ x: 1, y: 3, _persecutorTurn: 5 });
  });
});

describe('Sparkmage discharge', () => {
  it.each([false, true])('can hit another unit here without hitting the caster or crossing regions (Dagger: %s)', async dagger => {
    const g = table('Sparkmage'), av = g.avatars[1];
    const victim = minion(g, av.x, av.y);
    const buried = minion(g, av.x, av.y);
    Object.assign(buried, { id: 'buried', region: 'underground', burrowing: true });
    if (dagger) {
      const art: Artifact = { id: 'dagger', kind: 'Artifact', name: 'Poisonous Dagger', owner: 1,
        player: 1, region: 'surface', x: av.x, y: av.y, carriedBy: av.id };
      g.artifacts.push(art); av.carrying.push(art.id);
      onArtifactConjured(g, art); refreshUnitArtifactPassives(g, av);
    }
    Object.assign(g, { _sparkmageAirSum: { 1: 1, 2: 0 } });
    g.board[2][2].site = null;
    await activate(g, req => {
      if (req.kind !== 'single' || req.title !== 'Sparkmage') throw new Error(req.title);
      expect(req.options.map(o => o.label)).not.toContain('Tile 13 · surface');
      req.resolve(req.options.find(o => o.label === 'Tile 18 · surface')?.value);
    });
    expect(av).toMatchObject({ tapped: true, life: 20 });
    expect(buried.damage).toBe(0);
    expect(victim.damage).toBe(1);
    expect(g.board[av.y][av.x].units.includes(victim)).toBe(!dagger);
    expect(g.cemetery[2]).toHaveLength(dagger ? 1 : 0);
  });

  it('does not spend a tap if the location choice is cancelled', async () => {
    const g = table('Sparkmage');
    Object.assign(g, { _sparkmageAirSum: { 1: 1, 2: 0 } });
    await activate(g, req => {
      if (req.kind !== 'single') throw new Error(req.title);
      req.resolve(null);
    });
    expect(g.avatars[1].tapped).toBe(false);
  });
});
