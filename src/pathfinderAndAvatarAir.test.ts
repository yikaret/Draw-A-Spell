import { describe, expect, it } from 'vitest';
import {
  activateAvatarSecondaryForTest,
  activatePathfinderSite,
  endTurnForTest,
  startGameForTest,
  startGameWithConfig,
  threshold,
  withModalQueueForTest,
  type Card,
  type Game,
  type PlayerId,
  type Site,
  type Token,
} from './App';

type GameSetup = Parameters<typeof startGameWithConfig>[0];

const avatarCard = (pid: PlayerId, name: 'Pathfinder' | 'Avatar of Air' | 'Sorcerer'): Extract<Card, { kind: 'Avatar' }> => ({
  id: `a${pid}`, kind: 'Avatar', name, element: 'Air', power: 1, life: 20,
  code: name === 'Pathfinder' ? 'PATHFINDER' : name === 'Avatar of Air' ? 'AVATAR_AIR' : 'SORCERER',
});

const atlas = (id: string, name = id): Extract<Card, { kind: 'Site' }> => ({
  id, name, kind: 'Site', elements: ['Earth'], image: `/${id}.png`, text: 'A test site.',
});
const spell = (id: string): Extract<Card, { kind: 'Spell' }> => ({
  id, name: 'Lightning Bolt', kind: 'Spell', element: 'Air', cost: 1, threshold: { Air: 1 }, spellCode: 'LIGHTNING_BOLT',
});
const setup = (
  a: 'Pathfinder' | 'Avatar of Air' = 'Pathfinder', b: 'Avatar of Air' | 'Sorcerer' = 'Sorcerer',
  aSites: Card[] = [], bSites: Card[] = [],
): GameSetup => ({
  avatars: { 1: { card: avatarCard(1, a) }, 2: { card: avatarCard(2, b) } },
  decks: { 1: { atlas: aSites, spellbook: ['a', 'b', 'c'].map(spell) }, 2: { atlas: bSites, spellbook: ['d', 'e', 'f'].map(spell) } },
});

function addSite(g: Game, x: number, y: number, name: string, controller: PlayerId, elements: Site['elements'] = ['Earth']): Site {
  const site: Site = { id: name, name, type: 'Site', controller, elements, isWater: elements.includes('Water') };
  g.board[y][x].site = site;
  return site;
}

function addMinion(g: Game, x: number, y: number, name: string, player: PlayerId, stealth = false): Token {
  const unit: Token = { id: name, name, kind: 'Token', player, x, y, region: 'surface', tapped: false, element: 'Air', power: 2, stealth, carrying: [] };
  g.board[y][x].units.push(unit);
  return unit;
}

async function choosePathfinder(g: Game, target: { x: number; y: number }, axis: 'row' | 'column' = 'row') {
  const offered: { x: number; y: number }[] = [];
  await withModalQueueForTest(req => {
    if (req.kind !== 'single') return;
    expect(req.pid).toBe(1);
    if (req.title === 'Rift Valley') {
      req.resolve(axis);
      return;
    }
    const coords = req.options.map(choice => choice.value as { x: number; y: number });
    offered.push(...coords);
    req.resolve(coords.find(pos => pos.x === target.x && pos.y === target.y) ?? null);
  }, async () => {
    activatePathfinderSite(g, 1);
    for (let i = 0; i < 8; i++) await Promise.resolve();
  });
  return offered;
}

describe('Pathfinder', () => {
  it('prefills no Atlas cards, keeps the first site on top, and requires that site under its first-turn starting Avatar', () => {
    const cards = [atlas('opening', 'Ghost Town'), atlas('next'), atlas('last')];
    const g = startGameWithConfig(setup('Pathfinder', 'Sorcerer', cards, [atlas('x'), atlas('y'), atlas('z')]), 'human', {
      shuffleDecks: false, skipMulligan: true, skipAvatarDeckValidation: true,
    });
    expect(g.handAtlas[1]).toEqual([]);
    expect(g.handSpells[1].length).toBe(3);
    expect(g.handAtlas[2].length).toBe(3);
    expect(g.decks[1].atlas.map(card => card.id)).toEqual(['opening', 'next', 'last']);
    expect(g.phase).toBe('Main');
    endTurnForTest(g);
    expect(g.turn).toBe(1);

    const { x, y } = g.avatars[1];
    activatePathfinderSite(g, 1);
    expect(g.board[y][x].site).toMatchObject({
      name: 'Ghost Town', image: '/opening.png', text: 'A test site.', elements: ['Earth'], controller: 1,
      _ownerPid: 1, _pos: { x, y }, _srcCard: { id: 'opening' },
    });
    expect(g.log.some(line => line.includes('Ghost Town — Genesis: gain 1 mana'))).toBe(true);
    expect(g.firstTurnSiteLock[1]).toBe(false);
    expect(g.handAtlas[1]).toEqual([]);
    expect(g.decks[1].atlas.map(card => card.id)).toEqual(['next', 'last']);
  });

  it('offers only cardinally adjacent locations and uses the normal movement and Water affinity after playing', async () => {
    const top = { ...atlas('water'), elements: ['Water' as const] };
    const g = startGameForTest(setup('Pathfinder', 'Sorcerer', [top]));
    g.decks[1].atlas = [top];
    const { x, y } = g.avatars[1];
    addSite(g, x, y, 'Uncontrolled Origin', 2); // No allied sites required.
    const target = { x: x - 1, y };
    const offered = await choosePathfinder(g, target);
    expect(offered).toContainEqual(target);
    expect(offered.every(pos => Math.abs(pos.x - x) + Math.abs(pos.y - y) === 1)).toBe(true);
    expect(g.avatars[1]).toMatchObject({ ...target, tapped: true });
    expect(g.board[y][x - 1].site).toMatchObject({ name: 'water', controller: 1, isWater: true });
    expect(threshold(g, 1).Water).toBe(1);
  });

  it('leaves the site in play when its own Genesis makes Pathfinder unable to move', async () => {
    const card = atlas('mud', 'Quagmire');
    const g = startGameForTest(setup('Pathfinder', 'Sorcerer', [card]));
    g.decks[1].atlas = [card];
    const { x, y } = g.avatars[1];
    addSite(g, x, y, 'Origin', 1);
    await choosePathfinder(g, { x: x - 1, y });
    expect(g.avatars[1]).toMatchObject({ x, y, tapped: true });
    expect(g.board[y][x - 1].site?.name).toBe('Quagmire');
    expect(g.decks[1].atlas.length).toBe(0);
    expect(g.log.some(line => line.includes('cannot move onto it'))).toBe(true);
  });

  it('leaves the site in play when Sphere of Animosity prevents Pathfinder from moving outside', async () => {
    const card = atlas('new');
    const g = startGameForTest(setup('Pathfinder', 'Sorcerer', [card]));
    g.decks[1].atlas = [card];
    const { x, y } = g.avatars[1];
    addSite(g, x, y, 'Origin', 1);
    g.auras.push({
      id: 'sphere', name: 'Sphere of Animosity', kind: 'Aura', player: 2, shape: '2x2',
      cost: 2, threshold: { Earth: 1 }, element: 'Earth', anchor: { x, y: y - 1 },
    });
    await choosePathfinder(g, { x: x - 1, y });
    expect(g.avatars[1]).toMatchObject({ x, y });
    expect(g.board[y][x - 1].site?.name).toBe('new');
    expect(g.log.some(line => line.includes('Sphere of Animosity binds the avatar'))).toBe(true);
  });

  it('fulfills the opening by playing Postern Gate even though its control changes', () => {
    const card = atlas('postern', 'Postern Gate');
    const g = startGameForTest(setup('Pathfinder', 'Sorcerer', [card]));
    g.firstTurnSiteLock[1] = true;
    g.decks[1].atlas = [card];
    const { x, y } = g.avatars[1];
    activatePathfinderSite(g, 1);
    expect(g.board[y][x].site?.controller).toBe(2);
    expect(g.firstTurnSiteLock[1]).toBe(false);
  });

  it('reveals but does not consume the top Atlas card if no adjacent placement is legal', () => {
    const card = atlas('stuck', 'Not playable');
    const g = startGameForTest(setup('Pathfinder', 'Sorcerer', [card]));
    g.decks[1].atlas = [card];
    const { x, y } = g.avatars[1];
    for (const [dx, dy] of [[0, 0], [-1, 0], [1, 0], [0, -1]]) addSite(g, x + dx, y + dy, `Room ${dx}:${dy}`, 2);
    activatePathfinderSite(g, 1);
    expect(g.avatars[1].tapped).toBe(true);
    expect(g.decks[1].atlas).toEqual([card]);
    expect(g.log.some(line => line.includes('stays on top'))).toBe(true);
  });

  it('uses Mirage alternate placement to recall an adjacent controlled site', async () => {
    const card = atlas('mirage', 'Mirage');
    const g = startGameForTest(setup('Pathfinder', 'Sorcerer', [card]));
    g.decks[1].atlas = [card];
    const { x, y } = g.avatars[1];
    addSite(g, x, y, 'Origin', 1);
    addSite(g, x - 1, y, 'Recall Me', 1);
    await choosePathfinder(g, { x: x - 1, y });
    expect(g.handAtlas[1].map(entry => entry.name)).toEqual(['Recall Me']);
    expect(g.board[y][x - 1].site?.name).toBe('Mirage');
    expect(g.avatars[1].x).toBe(x - 1);
  });

  it('can reveal Rift Valley and make room to play it in an occupied adjacent square', async () => {
    const card = atlas('rift', 'Rift Valley');
    const g = startGameForTest(setup('Pathfinder', 'Sorcerer', [card]));
    g.decks[1].atlas = [card];
    const { x, y } = g.avatars[1];
    addSite(g, x, y, 'Origin', 1);
    addSite(g, x, y - 1, 'Before Rift', 1);
    expect(await choosePathfinder(g, { x, y: y - 1 })).toContainEqual({ x, y: y - 1 });
    expect(g.board[y - 1][x].site?.name).toBe('Rift Valley');
    expect(g.board.flat().some(cell => cell.site?.name === 'Before Rift')).toBe(true);
    expect(g.avatars[1]).toMatchObject({ x, y: y - 1 });
  });
});

async function chooseFlight(g: Game, pid: PlayerId, unitId: string): Promise<string[]> {
  const labels: string[] = [];
  await withModalQueueForTest(req => {
    if (req.kind !== 'single') return;
    expect(req.pid).toBe(pid);
    labels.push(...req.options.map(option => option.label));
    req.resolve(req.options.find(option => option.value === unitId)?.value ?? null);
  }, async () => {
    activateAvatarSecondaryForTest(g, pid);
    for (let i = 0; i < 8; i++) await Promise.resolve();
  });
  return labels;
}

describe('Avatar of Air', () => {
  it('offers no remote Air site and does not consume the use while the Avatar stands on Earth', async () => {
    const g = startGameForTest(setup('Avatar of Air', 'Avatar of Air'));
    const { x, y } = g.avatars[1];
    addSite(g, x, y, 'Dry Origin', 1);
    addSite(g, 0, 1, 'Remote Air', 2, ['Air']);
    addSite(g, 0, 2, 'Remote Destination', 2);
    const unit = addMinion(g, 0, 1, 'Remote Ally', 1);
    expect(await chooseFlight(g, 1, unit.id)).toEqual([]);
    expect(unit).toMatchObject({ x: 0, y: 1 });
    expect(g.log[0]).toContain('occupy an Air site');
  });

  it('selects visible enemies sharing the occupied Air site, hides Stealth and resolves Bottomless Pit on landing', async () => {
    const g = startGameForTest(setup('Avatar of Air', 'Avatar of Air'));
    const { x, y } = g.avatars[1];
    addSite(g, x, y, 'Enemy-Controlled Air', 2, ['Air']);
    addSite(g, x - 1, y - 1, 'Bottomless Pit', 2);
    const enemy = addMinion(g, x, y, 'Visible Enemy', 2);
    const stealth = addMinion(g, x, y, 'Hidden Enemy', 2, true);
    const labels = await chooseFlight(g, 1, enemy.id);
    expect(labels).toContain('Visible Enemy (P2)');
    expect(labels.some(label => label.includes('Hidden Enemy'))).toBe(false);
    expect(g.board[y - 1][x - 1].units).not.toContain(enemy);
    expect(g.board[y][x].units).toContain(stealth);
    expect(g.log.some(line => line.includes('Visible Enemy falls into the Bottomless Pit'))).toBe(true);
    expect(g.avatars[1].tapped).toBe(false);
  });

  it('tracks a use on the acting Avatar, not its mirror or another turn', async () => {
    const g = startGameForTest(setup('Avatar of Air', 'Avatar of Air'));
    for (const pid of [1, 2] as const) {
      const { x, y } = g.avatars[pid];
      addSite(g, x, y, `Air ${pid}`, pid, ['Air']);
      addSite(g, x - 1, y, `Landing ${pid}`, pid);
    }
    const p1 = g.avatars[1], p2 = g.avatars[2];
    const rider1 = addMinion(g, p1.x, p1.y, 'First Rider', 1);
    const rider2 = addMinion(g, p2.x, p2.y, 'Second Rider', 2);
    await chooseFlight(g, 1, rider1.id);
    expect(rider1.x).toBe(p1.x - 1);
    const another = addMinion(g, p1.x, p1.y, 'Later Rider', 1);
    await chooseFlight(g, 1, another.id);
    expect(another.x).toBe(p1.x);
    g.turn = 2;
    await chooseFlight(g, 2, rider2.id);
    expect(rider2.x).toBe(p2.x - 1);
    g.turn = 1;
    g.turnNumber += 2;
    await chooseFlight(g, 1, another.id);
    expect(another.x).toBe(p1.x - 1);
  });
});
