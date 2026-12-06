import { describe, expect, it } from 'vitest';
import { addBearerArtifactActions, grantWard, startGameForTest, strikeDamagePlus, unitThresholdHPPlus, withModalQueueForTest, type Artifact, type Card, type Game, type Token } from './App';
import { runSpell } from './abilities/spells';

function testGame() {
  const avatar: Extract<Card, { kind: 'Avatar' }> = {
    id: 'sorcerer', kind: 'Avatar', name: 'Sorcerer', element: 'Air', power: 1, life: 20, code: 'SORCERER',
  };
  return startGameForTest({
    avatars: { 1: { card: avatar }, 2: { card: avatar } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
}

function minion(g: Game, id: string, overrides: Partial<Token> = {}) {
  const token: Token = {
    id, name: 'Ogre Goons', kind: 'Token', player: 2, x: 2, y: 2, region: 'surface', element: 'Earth',
    power: 3, damage: 0, tapped: false, carrying: [], ...overrides,
  };
  g.board[token.y][token.x].units.push(token);
  return token;
}

function attach(g: Game, name: string, id: string) {
  const bearer = g.avatars[1];
  const artifact: Artifact = {
    id, kind: 'Artifact', name, owner: 1, player: 1,
    x: bearer.x, y: bearer.y, region: bearer.region, carriedBy: bearer.id,
  };
  g.artifacts.push(artifact);
  bearer.carrying.push(artifact.id);
}

function whipGame() {
  const g = testGame();
  attach(g, 'Bull Whip', 'whip');
  g.board[2][2].site = { id: 'site', type: 'Site', name: 'Firm Ground', controller: 1, elements: [], isWater: false };
  return g;
}

function lash(g: Game) {
  return new Promise<Game>(resolve => {
    const actions: Parameters<typeof addBearerArtifactActions>[3] = [];
    addBearerArtifactActions(g, g.avatars[1], 1, actions, resolve);
    actions.find(action => action.label === 'Lash with Bull Whip')!.onClick();
  });
}

describe('Bull Whip kill credit', () => {
  it.each(['before the lash', 'after the lash'])('awards the Crown bonus when equipped %s', async timing => {
    const g = whipGame();
    if (timing === 'before the lash') attach(g, 'Crown of the Victor', 'crown');
    const victim = minion(g, 'victim', { damage: 2 });
    expect(strikeDamagePlus(g, g.avatars[1])).toBe(1);

    const next = await lash(g);
    expect(next.board[2][2].units).not.toContainEqual(expect.objectContaining({ id: victim.id }));
    expect(next.queue).toContainEqual({
      type: 'UNIT_DIED', unitId: victim.id, killerIds: [next.avatars[1].id],
    });
    expect(strikeDamagePlus(next, next.avatars[1])).toBe(timing === 'before the lash' ? 4 : 1);
    next.turnNumber += 2;
    if (timing === 'after the lash') attach(next, 'Crown of the Victor', 'crown');
    expect(strikeDamagePlus(next, next.avatars[1])).toBe(4);
  });

  it.each(['nonlethal', 'warded'])('does not award the Crown bonus for a %s lash', async outcome => {
    const g = whipGame();
    attach(g, 'Crown of the Victor', 'crown');
    const victim = minion(g, 'victim', { damage: outcome === 'warded' ? 2 : 0 });
    if (outcome === 'warded') grantWard(victim, 1, g);
    const next = await lash(g);
    const survivor = next.board[2][2].units.find(unit => unit.id === victim.id);
    expect(survivor).toMatchObject({ damage: outcome === 'warded' ? 2 : 1 });
    expect(next.queue).not.toContainEqual(expect.objectContaining({ type: 'UNIT_DIED', unitId: victim.id }));
    expect(strikeDamagePlus(next, next.avatars[1])).toBe(1);
  });
});

describe('unit target menus', () => {
  it('distinguishes same-name Bull Whip targets by remaining HP without showing a hidden copy', async () => {
    const g = whipGame();
    const healthy = minion(g, 'healthy');
    const wounded = minion(g, 'wounded', { damage: 2 });
    const hidden = minion(g, 'hidden', { stealth: true });

    let options: { label: string; value: unknown }[] = [];
    const next = await withModalQueueForTest(request => {
      if (request.kind !== 'single' || request.title !== 'Bull Whip') return;
      options = request.options;
      request.resolve(wounded.id);
    }, () => lash(g));

    expect(options).toEqual([
      { label: 'Ogre Goons #1 · 3/3 HP · P2 · Tile 13 · Surface', value: healthy.id },
      { label: 'Ogre Goons #2 · 1/3 HP · P2 · Tile 13 · Surface', value: wounded.id },
    ]);
    expect(next.board[2][2].units.map(unit => unit.id)).toEqual([healthy.id, hidden.id]);
    expect(healthy.damage).toBe(0);
    expect(hidden.damage).toBe(0);
  });

  it('also numbers equally healthy copies in a shared spell target picker', async () => {
    const g = testGame();
    const first = minion(g, 'first');
    const second = minion(g, 'second', { tapped: true });
    let options: { label: string; value: unknown }[] = [];
    const resolved = await withModalQueueForTest(request => {
      if (request.kind !== 'single' || request.title !== 'Shrink') return;
      options = request.options;
      request.resolve(1);
    }, () => runSpell(g, 1, { name: 'Shrink', spellCode: 'SHRINK' }, { kind: 'click', x: 2, y: 2 }));

    expect(options).toEqual([
      { label: 'Ogre Goons #1 · 3/3 HP · P2 · Tile 13 · Surface', value: 0 },
      { label: 'Ogre Goons #2 · 3/3 HP · P2 · Tile 13 · Surface · Tapped', value: 1 },
    ]);
    expect(resolved).toBe(true);
    expect(unitThresholdHPPlus(g, first)).toBe(3);
    expect(unitThresholdHPPlus(g, second)).toBe(1);
  });
});
