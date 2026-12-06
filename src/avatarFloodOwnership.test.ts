import { describe, expect, it } from 'vitest';
import { runSpell } from './abilities/spells';
import {
  activateAvatarSecondaryForTest,
  isSiteWater,
  startGameForTest,
  threshold,
  withModalQueueForTest,
  type Card,
  type Game,
  type PlayerId,
  type Site,
  type Token,
} from './App';

const avatarCard = (pid: PlayerId, name: 'Waveshaper' | 'Avatar of Water'): Extract<Card, { kind: 'Avatar' }> => ({
  id: `avatar-${pid}`, kind: 'Avatar', name, element: 'Water', life: 20, power: 1,
  code: name === 'Waveshaper' ? 'WAVESHAPER' : 'AVATAR_WATER',
});

function fixture(second: 'Waveshaper' | 'Avatar of Water' = 'Waveshaper') {
  return startGameForTest({
    avatars: { 1: { card: avatarCard(1, 'Waveshaper') }, 2: { card: avatarCard(2, second) } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
}

function addSite(g: Game, x: number, y: number, name: string, controller: PlayerId, water = false): Site {
  const site: Site = {
    id: name, type: 'Site', name, controller, elements: water ? ['Water'] : ['Earth'],
    isWater: water, floodedByPid: null,
  };
  g.board[y][x].site = site;
  return site;
}

function addMinion(g: Game, x: number, y: number, id: string, submerge: boolean): Token {
  const token: Token = {
    id, name: id, kind: 'Token', player: 2, element: 'Water', x, y, region: 'surface',
    tapped: false, submerge, carrying: [],
  };
  g.board[y][x].units.push(token);
  return token;
}

async function flood(g: Game, pid: PlayerId, siteId: string, teleport = false) {
  let offered: string[] = [];
  g.turn = pid;
  g.turnNumber++;
  g.phase = 'Main';
  g.avatars[pid].tapped = false;
  await withModalQueueForTest(request => {
    expect(request.pid).toBe(pid);
    if (request.kind === 'single') {
      offered = request.options.map(option => String(option.value));
      request.resolve(offered.includes(siteId) ? siteId : null);
    }
    if (request.kind === 'confirm') request.resolve(teleport);
  }, async () => {
    activateAvatarSecondaryForTest(g, pid);
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
  return offered;
}

describe('Waveshaper flood scope', () => {
  it('requires the Avatar to occupy water rather than letting a remote owned water site enable flooding', async () => {
    const g = fixture();
    const { x, y } = g.avatars[1];
    addSite(g, x, y, 'Dry Start', 1);
    addSite(g, 0, 0, 'Remote Water', 1, true);
    const remote = addSite(g, 1, 0, 'Remote Bank', 1);

    expect(await flood(g, 1, remote.id)).toEqual([]);
    expect(g.avatars[1].tapped).toBe(false);
    expect(isSiteWater(g, remote, 1, 0)).toBe(false);
  });

  it('reaches diagonally through connected water regardless of controller, but not from a disconnected allied body', async () => {
    const g = fixture();
    const { x, y } = g.avatars[1];
    addSite(g, x, y, 'Enemy Start', 2, true);
    addSite(g, x, y - 1, 'Enemy Channel', 2, true);
    const target = addSite(g, x - 1, y - 2, 'Diagonal Bank', 1);
    addSite(g, 4, 0, 'Remote Water', 1, true);
    const remote = addSite(g, 4, 1, 'Remote Bank', 1);

    const offered = await flood(g, 1, target.id);
    expect(offered).toContain(target.id);
    expect(offered).not.toContain(remote.id);
    expect(isSiteWater(g, target, x - 1, y - 2)).toBe(true);
    expect(threshold(g, 1).Water).toBe(2); // Remote Water plus the newly flooded allied bank.
  });

  it('may flood the same site again and only taps minions without Submerge', async () => {
    const g = fixture();
    const { x, y } = g.avatars[1];
    addSite(g, x, y, 'Occupied Water', 1, true);
    const target = addSite(g, x - 1, y, 'Bank', 2);
    const plain = addMinion(g, x - 1, y, 'Plain Minion', false);
    const diver = addMinion(g, x - 1, y, 'Diving Minion', true);
    await flood(g, 1, target.id);
    expect(plain.tapped).toBe(true);
    expect(plain.skipUntapOnce).toBe(true);
    expect(diver.tapped).toBe(false);
    plain.tapped = false;
    plain.skipUntapOnce = false;

    expect(await flood(g, 1, target.id)).toContain(target.id);
    expect(Object.values(target.avatarFloodSources ?? {})).toEqual([1]);
    expect(plain.tapped).toBe(true);
    expect(plain.skipUntapOnce).toBe(true);
    expect(isSiteWater(g, target, x - 1, y)).toBe(true);
    expect(threshold(g, 2).Water).toBe(1); // The site's controller receives its affinity, not the flooding Avatar.
  });

  it('taps minions on Bedrock without modifying the immutable site', async () => {
    const g = fixture();
    const { x, y } = g.avatars[1];
    addSite(g, x, y, 'Occupied Water', 1, true);
    const target = addSite(g, x - 1, y, 'Bedrock', 2);
    const plain = addMinion(g, x - 1, y, 'Plain Minion', false);
    expect(await flood(g, 1, target.id)).toContain(target.id);
    expect(isSiteWater(g, target, x - 1, y)).toBe(false);
    expect(plain.tapped).toBe(true);
    expect(plain.skipUntapOnce).toBe(true);
  });

  it('recognizes the titled flood as Water for other spells and underwater movement', async () => {
    const g = fixture();
    const { x, y } = g.avatars[1];
    addSite(g, x, y, 'Occupied Water', 1, true);
    const target = addSite(g, x - 1, y, 'Bank', 2);
    const diver = addMinion(g, x - 1, y, 'Diving Minion', true);
    await flood(g, 1, target.id);
    expect(target.isWater).toBe(false); // Printed/raw water is unchanged.

    await withModalQueueForTest(request => {
      if (request.kind === 'single') request.resolve(request.options[0].value);
    }, async () => {
      expect(await runSpell(g, 1, { name: 'Drown', spellCode: 'DROWN' }, { kind: 'click', x: x - 1, y })).toBe(true);
    });
    expect(diver.region).toBe('underwater');
  });
});

describe('Avatar flood lifetime', () => {
  it.each(['Waveshaper', 'Avatar of Water'] as const)('keeps both sources independent when the other Avatar is %s', async (second) => {
    const g = fixture(second);
    for (let y = 0; y < g.height; y++) addSite(g, 2, y, `Water ${y}`, y < 2 ? 2 : 1, true);
    const shared = addSite(g, 1, 2, 'Shared Bank', 1);
    const p1Next = addSite(g, 3, 3, 'P1 Next', 1);
    const p2Next = addSite(g, 3, 0, 'P2 Next', 2);

    await flood(g, 1, shared.id);
    await flood(g, 2, shared.id);
    expect(Object.values(shared.avatarFloodSources ?? {})).toEqual([1, 2]);
    await flood(g, 1, p1Next.id);
    expect(Object.values(shared.avatarFloodSources ?? {})).toEqual([2]);
    expect(isSiteWater(g, shared, 1, 2)).toBe(true);
    await flood(g, 2, p2Next.id);
    expect(isSiteWater(g, shared, 1, 2)).toBe(false);
    expect(isSiteWater(g, p1Next, 3, 3)).toBe(true);
    expect(isSiteWater(g, p2Next, 3, 0)).toBe(true);
  });

  it('follows the site when it moves and never restores over a different flood effect', async () => {
    const g = fixture();
    const { x, y } = g.avatars[1];
    addSite(g, x, y, 'Occupied Water', 1, true);
    const target = addSite(g, x - 1, y, 'Moving Bank', 2);
    const next = addSite(g, x + 1, y, 'New Bank', 2);
    await flood(g, 1, target.id);
    // A site move preserves the site card identity and transfers all of its modifiers.
    g.board[y][x - 1].site = null;
    g.board[y - 1][x - 1].site = target;
    expect(isSiteWater(g, target, x - 1, y - 1)).toBe(true);
    target.isWater = true;
    target.floodedByPid = 2; // A different ongoing flood.

    await flood(g, 1, next.id);
    expect(target.avatarFloodSources).toBeUndefined();
    expect(target.floodedByPid).toBe(2);
    expect(isSiteWater(g, target, x - 1, y - 1)).toBe(true);
  });

  it('still lets Avatar of Water teleport, but does not expand its flood range to diagonals', async () => {
    const g = fixture('Avatar of Water');
    const { x, y } = g.avatars[2];
    addSite(g, x, y, 'Occupied Water', 1, true);
    const target = addSite(g, x - 1, y, 'Adjacent Bank', 1);
    addSite(g, x + 1, y, 'Adjacent Bank Two', 1);
    const diagonal = addSite(g, x + 1, y + 1, 'Diagonal Bank', 1);
    const offered = await flood(g, 2, target.id, true);
    expect(offered).toContain(target.id);
    expect(offered).not.toContain(diagonal.id);
    expect(g.avatars[2]).toMatchObject({ x: x - 1, y });
  });
});
