import { describe, expect, it } from 'vitest';
import {
  banishUnitInstance, destroyArtifact, isMinionDisabledHere, killUnitDirect, resolveGargantulaGenesis,
  returnUnitToOwnerHand, startGameForTest, syncInfusionFactoryAutomata, type Artifact, type Card, type Game, type Token,
} from './App';

function setup(factory = false) {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> =>
    ({ id, kind: 'Avatar', name: 'Sorcerer', element: 'Earth', life: 20, power: 1, code: 'SORCERER' });
  const g = startGameForTest({ avatars: { 1: { card: avatar('p1') }, 2: { card: avatar('p2') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } } });
  g.turn = factory ? 1 : 2;
  g.turnNumber = 4;
  g.phase = 'Main';
  for (const [y, row] of g.board.entries()) for (const [x, cell] of row.entries()) {
    cell.site = { id: `site-${x}-${y}`, type: 'Site', name: x === 1 && y === 1 && factory ? 'Infusion Factory' : 'Firm Ground',
      controller: 1, elements: ['Earth'], isWater: false };
  }
  return g;
}

function relic(g: Game, name: string): Artifact {
  const card: Extract<Card, { kind: 'ArtifactCard' }> = { id: name, kind: 'ArtifactCard', name, cost: 3 };
  const art: Artifact = { id: card.id, kind: 'Artifact', name, owner: 1, player: null, x: 2, y: 1, region: 'surface' };
  Object.assign(art, { _srcCard: card });
  g.artifacts.push(art);
  g.board[1][2].artifacts.push(art);
  return art;
}

function body(g: Game): Token {
  return g.board[1][2].units.find((unit): unit is Token => unit.kind === 'Token')!;
}

describe('artifact animation log attribution', () => {
  it('credits the Wardens when they return after Gargantula cocoons them without a Factory', async () => {
    const g = setup();
    const art = relic(g, 'Tombstone Wardens');
    syncInfusionFactoryAutomata(g);
    const wardens = body(g);
    const spider: Token = { id: 'spider', kind: 'Token', name: 'Gargantula', player: 2, x: 1, y: 1,
      region: 'surface', element: 'Earth', tapped: false, power: 2, carrying: [] };
    g.board[1][1].units.push(spider);
    (g as Game & { _cpuPlayerIds?: number[] })._cpuPlayerIds = [2];

    expect(await resolveGargantulaGenesis(g, spider.id)).toBe(true);
    expect(isMinionDisabledHere(g, wardens)).toBe(true);
    expect(g.log).toContain('Gargantula cocoons Tombstone Wardens.');
    g.turn = 1;
    ++g.turnNumber;
    expect(syncInfusionFactoryAutomata(g)).toBe(true);
    expect(syncInfusionFactoryAutomata(g)).toBe(false);

    expect(g.log.filter(entry => entry === 'Tombstone Wardens return to their monument.')).toHaveLength(1);
    expect(g.log).not.toContainEqual(expect.stringContaining('Infusion Factory'));
    expect(g.board[1][1].units).toEqual([spider]);
    expect(g.board[1][1].artifacts).toEqual([art]);
    expect(g.cemetery[1]).toEqual([]);
  });

  it('credits Infusion Factory when its actual animation of the Wardens ends', () => {
    const g = setup(true);
    const art = relic(g, 'Tombstone Wardens');
    syncInfusionFactoryAutomata(g);
    expect(body(g)).toMatchObject({ name: 'Tombstone Wardens Automaton', power: 2 });
    g.board[1][1].site = null;
    syncInfusionFactoryAutomata(g);
    expect(g.log).toContain('Infusion Factory releases Tombstone Wardens as it is no longer adjacent to an active factory.');
    expect(g.log).not.toContain('Tombstone Wardens return to their monument.');
    expect(g.board[1][2].artifacts).toEqual([art]);
  });

  it('does not credit the Factory after the same body switches to native Wardens animation', () => {
    const initial = setup(true);
    const art = relic(initial, 'Tombstone Wardens');
    Object.assign(art, { _animationTimestamp: 2 });
    Object.assign(initial.board[1][1].site!, { _animationTimestamp: 1 });
    syncInfusionFactoryAutomata(initial);
    // A network snapshot can have separate copies of the two links.
    const g: Game = JSON.parse(JSON.stringify(initial));
    const id = body(g).id;
    g.turn = 2;
    syncInfusionFactoryAutomata(g);
    expect(body(g)).toMatchObject({ id, name: 'Tombstone Wardens', power: 5 });
    expect(g.log).not.toContainEqual(expect.stringContaining('releases'));

    g.log.length = 0;
    // The departed body isn't always still discoverable when the artifact is removed.
    g.board[1][2].units = [];
    expect(destroyArtifact(g, g.artifacts[0])).toBe(true);
    expect(g.log).toContain('The animation of Tombstone Wardens ends as the artifact is destroyed.');
    expect(g.log).not.toContainEqual(expect.stringContaining('Infusion Factory'));
    expect(g.cemetery[1].filter(card => card.name === art.name)).toHaveLength(1);
  });

  it('still credits the Factory when its Automaton is destroyed after leaving the grid', () => {
    const g = setup(true);
    relic(g, 'Wiccan Tools');
    syncInfusionFactoryAutomata(g);
    killUnitDirect(g, body(g));
    expect(g.log).toContain('Infusion Factory releases Wiccan Tools as the artifact is destroyed.');
    expect(g.cemetery[1].filter(card => card.name === 'Wiccan Tools')).toHaveLength(1);
  });

  it.each(['Purge Juggernaut', 'Crave Golem', 'Wicker Manikin'])('does not mention the Factory when a native %s is banished', name => {
    const g = setup();
    relic(g, name);
    syncInfusionFactoryAutomata(g);
    banishUnitInstance(g, body(g));
    expect(g.log).toContain(`The animation of ${name} ends as the artifact is banished.`);
    expect(g.log).not.toContainEqual(expect.stringContaining('Infusion Factory'));
    expect(g.banished[1].filter(card => card.name === name)).toHaveLength(1);
    expect(g.cemetery[1]).toEqual([]);
  });

  it('does not log destruction when the native Wardens return to hand', () => {
    const g = setup();
    relic(g, 'Tombstone Wardens');
    syncInfusionFactoryAutomata(g);
    expect(returnUnitToOwnerHand(g, body(g))).toBe(true);
    expect(g.log).toContain('The animation of Tombstone Wardens ends as the artifact returns to its owner’s hand.');
    expect(g.log).not.toContainEqual(expect.stringMatching(/destroyed|Infusion Factory/));
    expect(g.handSpells[1].filter(card => card.name === 'Tombstone Wardens')).toHaveLength(1);
    expect(g.cemetery[1]).toEqual([]);
  });

  it('labels an older native Wardens save correctly before it has reanimated', () => {
    const g = setup();
    const art = relic(g, 'Tombstone Wardens');
    syncInfusionFactoryAutomata(g);
    const token = body(g) as Token & { _infusionBinding?: unknown; _artifactMinionForm?: string; _tombstoneWardensArtifact?: Artifact };
    delete token._infusionBinding;
    delete token._artifactMinionForm;
    token._tombstoneWardensArtifact = art;
    g.artifacts = [];
    g.turn = 1;
    syncInfusionFactoryAutomata(g);
    expect(g.log).toContain('Tombstone Wardens return to their monument.');
    expect(g.log).not.toContainEqual(expect.stringContaining('Infusion Factory'));
    expect(g.board[1][2].artifacts).toEqual([art]);
  });
});
