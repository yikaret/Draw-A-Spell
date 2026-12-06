import { describe, expect, it } from 'vitest';
import {
  beginTurnForTest,
  drawSiteInstead,
  forcePlaceSite,
  placeSite,
  startGameForTest,
  tapAvatarForSite,
  withLiveGameProviderForTest,
  withModalQueueForTest,
  type AvatarCode,
  type Card,
  type Game,
} from './App';
import { getAvatarAbility } from './abilities/avatars';

type Pid = 1 | 2;
const codes = { Druid: 'DRUID', Enchantress: 'ENCHANTRESS', Seer: 'SEER' } as const satisfies Record<string, AvatarCode>;
const mirror = (name: keyof typeof codes) => startGameForTest({
  avatars: {
    1: { card: { id: 'avatar-1', kind: 'Avatar', name, code: codes[name], element: 'Earth', power: 1, life: 20 } },
    2: { card: { id: 'avatar-2', kind: 'Avatar', name, code: codes[name], element: 'Earth', power: 1, life: 20 } },
  },
  decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
});
const site = (id: string, name = id): Extract<Card, { kind: 'Site' }> => ({ id, name, kind: 'Site', elements: ['Earth'] });
const spell = (id: string, name = id): Extract<Card, { kind: 'Spell' }> => ({ id, name, kind: 'Spell', cost: 1, threshold: {}, element: 'Air', spellCode: 'LIGHTNING_BOLT' });
const tawny = (g: Game) => g.board.flatMap(row => row.flatMap(cell => cell.units.filter(u => u.name === 'Tawny')));
const flush = async () => { for (let i = 0; i < 7; i++) await Promise.resolve(); };

describe('Druid primary tap', () => {
  it.each([1, 2] as const)('only summons P%s Tawny from their own first-turn tap, not an extra opening site', (pid) => {
    const g = mirror('Druid');
    const other = (pid === 1 ? 2 : 1) as Pid;
    const av = g.avatars[pid];
    g.phase = 'Main';
    g.turn = other;
    g.firstTurnSiteLock[pid] = true;
    forcePlaceSite(g, pid, av.x, av.y, site('Opening'), 'Imperial Road');
    expect(g.firstTurnSiteLock[pid]).toBe(false);
    expect(tawny(g)).toEqual([]);

    g.turn = pid;
    g.turnNumber = pid;
    g.handAtlas[pid] = [site('Played')];
    tapAvatarForSite(g, pid);
    placeSite(g, pid, av.x - 1, av.y);
    expect(tawny(g)).toEqual([expect.objectContaining({ player: pid, x: av.x, y: av.y })]);
    expect(g.board[av.y][av.x - 1].site?.name).toBe('Played');
  });

  it('also summons when their own first-turn tap draws a site, but not on later turns even if Tawny dies', () => {
    const g = mirror('Druid');
    const av = g.avatars[1];
    g.phase = 'Main';
    forcePlaceSite(g, 1, av.x, av.y, site('Opening'));
    g.decks[1].atlas = [site('First Draw'), site('Second Draw')];
    tapAvatarForSite(g, 1);
    drawSiteInstead(g, 1);
    expect(tawny(g)).toHaveLength(1);
    expect(g.handAtlas[1].map(card => card.id)).toEqual(['First Draw']);

    g.board[av.y][av.x].units = g.board[av.y][av.x].units.filter(u => u.name !== 'Tawny');
    g.turnNumber = 3;
    av.tapped = false;
    tapAvatarForSite(g, 1);
    drawSiteInstead(g, 1);
    expect(tawny(g)).toHaveLength(0);
    expect(g.handAtlas[1].map(card => card.id)).toEqual(['First Draw', 'Second Draw']);
  });

  it('does not summon on a late first site', () => {
    const g = mirror('Druid');
    const av = g.avatars[1];
    g.phase = 'Main';
    g.turnNumber = 3;
    g.firstTurnSiteLock[1] = true;
    g.handAtlas[1] = [site('Late')];
    tapAvatarForSite(g, 1);
    placeSite(g, 1, av.x, av.y);
    expect(tawny(g)).toHaveLength(0);
  });
});

describe('Enchantress animation control', () => {
  it.each([1, 2] as const)('answers to P%s for an off-turn cast but leaves the opponent in control', async (caster) => {
    const g = mirror('Enchantress');
    const opponent = (caster === 1 ? 2 : 1) as Pid;
    g.turn = opponent;
    g.turnNumber = 6;
    g.phase = 'Main';
    const anchor = { x: 0, y: 1 };
    const aura = { id: 'opponent-aura', kind: 'Aura', name: 'Shared Test Aura', player: opponent, cost: 3, threshold: {}, element: 'Air', shape: '2x2', anchor } as const;
    g.auras.push(aura, { ...aura, id: 'own-aura', name: 'Own Aura', player: caster });
    const recipients: Array<Pid | undefined> = [];
    await withLiveGameProviderForTest(g, () => withModalQueueForTest(request => {
      recipients.push(request.pid);
      if (request.kind === 'confirm') request.resolve(true);
      else if (request.kind === 'single') request.resolve(0);
    }, async () => {
      await getAvatarAbility('Enchantress')!.beforeCardResolve!({ state: g, pid: caster }, spell('trigger'));
    }));
    expect(recipients).toEqual([caster, caster]);
    expect(g.auras.map(a => a.id)).toEqual(['own-aura']);
    expect(g.board[anchor.y][anchor.x].units).toContainEqual(expect.objectContaining({
      name: aura.name, player: opponent, power: 3, size2x2: true,
    }));

    g.turn = caster;
    g.turnNumber = 7;
    beginTurnForTest(g);
    expect(g.auras).toContainEqual(expect.objectContaining({ id: aura.id, player: opponent }));
    expect(g.board[anchor.y][anchor.x].units.some(u => u.name === aura.name)).toBe(false);
  });
});

describe('Seer vision privacy', () => {
  it.each([1, 2] as const)('only prompts P%s, offers both of their decks and never logs the card name', async (pid) => {
    const g = mirror('Seer');
    g.turn = pid;
    g.turnNumber = pid;
    const opponent = (pid === 1 ? 2 : 1) as Pid;
    g.decks[pid].atlas = [site('secret', 'Secret Atlas Card'), site('next')];
    g.decks[pid].spellbook = [spell('spell')];
    g.decks[opponent].atlas = [site('enemy')];
    const recipients: Array<Pid | undefined> = [];
    await withLiveGameProviderForTest(g, () => withModalQueueForTest(request => {
      recipients.push(request.pid);
      if (request.kind !== 'single') throw new Error('Expected a Seer choice');
      if (recipients.length === 1) {
        expect(request.options.map(o => o.label)).toEqual(['Atlas', 'Spellbook']);
        request.resolve('atlas');
      } else {
        expect(request.message).toContain('Secret Atlas Card');
        request.resolve('bottom');
      }
    }, async () => {
      getAvatarAbility('Seer')!.onTurnStart!({ state: g, pid });
      await flush();
    }));
    expect(recipients).toEqual([pid, pid]);
    expect(g.decks[pid].atlas.map(c => c.id)).toEqual(['next', 'secret']);
    expect(g.decks[opponent].atlas.map(c => c.id)).toEqual(['enemy']);
    expect(g.log).toContain(`P${pid}'s Seer puts the top Atlas card on the bottom.`);
    expect(g.log.join(' ')).not.toContain('Secret Atlas Card');
  });
});
