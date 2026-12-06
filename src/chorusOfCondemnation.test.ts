import { describe, expect, it, vi } from 'vitest';
import {
  resolveImmediateSpell, startGameForTest, withModalQueueForTest,
  type Artifact, type Card, type Token,
} from './App';

type Magic = Extract<Card, { kind: 'Spell' }>;
type SiteCard = Extract<Card, { kind: 'Site' }>;

function makeGame() {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
    id, kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', life: 20, power: 1, element: 'Air',
  });
  const g = startGameForTest({
    avatars: { 1: { card: avatar('p1') }, 2: { card: avatar('p2') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  g.turn = 1;
  g.turnNumber = 3;
  g.phase = 'Main';
  g.firstTurnSiteLock = { 1: false, 2: false };
  g.board[g.avatars[1].y][g.avatars[1].x].site = {
    id: 'one-site', type: 'Site', name: 'Spire', controller: 1, elements: ['Air'], isWater: false,
  };
  return g;
}

const magic = (id: string, name: string, cost = 0): Magic => ({
  id, name, cost, kind: 'Spell', element: 'Air', threshold: {},
});
const site = (id: string, name: string): SiteCard => ({ id, name, kind: 'Site', elements: ['Air'] });

describe('Chorus of Condemnation is an ordinary discard', () => {
  it('lets both players choose their own hidden card, without Kythera, Black Cat, or the spell being cast', async () => {
    const g = makeGame();
    const chorus = magic('chorus', 'Chorus of Condemnation', 1);
    const oneSpell = magic('one-spell', 'P1 kept spell');
    const twoSpell = magic('two-spell', 'P2 discarded spell');
    const oneSite = site('one-site-card', 'P1 discarded site');
    const twoSite = site('two-site-card', 'P2 kept site');
    g.handSpells[1].push(chorus, oneSpell);
    g.handSpells[2].push(twoSpell);
    g.handAtlas[1].push(oneSite);
    g.handAtlas[2].push(twoSite);

    const bearer = g.avatars[2];
    const mechanism: Artifact = {
      id: 'mechanism', kind: 'Artifact', name: 'Kythera Mechanism', owner: 2, player: 2,
      x: bearer.x, y: bearer.y, region: 'surface', carriedBy: bearer.id,
    };
    g.artifacts.push(mechanism);
    bearer.carrying.push(mechanism.id);
    const cat: Token = {
      id: 'cat', kind: 'Token', name: 'Black Cat', player: 2, element: 'Air',
      x: bearer.x, y: bearer.y, region: 'surface', power: 1, tapped: false, carrying: [],
    };
    g.board[cat.y][cat.x].units.push(cat);

    const prompted: number[] = [];
    const random = vi.spyOn(Math, 'random');
    try {
      await withModalQueueForTest(request => {
        if (request.kind === 'confirm') { request.resolve(true); return; }
        if (request.kind !== 'single') throw new Error(`Unexpected prompt: ${request.title}`);
        expect(request.title).toBe('Chorus of Condemnation');
        expect(request.allowCancel).toBe(false);
        expect(g.cemetery[1]).toEqual([]);
        expect(g.cemetery[2]).toEqual([]);
        expect(random).not.toHaveBeenCalled();
        const pid = request.pid!;
        prompted.push(pid);
        expect(request.options.map(option => option.label)).toEqual(pid === 1
          ? [oneSpell.name, oneSite.name] : [twoSpell.name, twoSite.name]);
        request.resolve(pid === 1 ? oneSite.id : twoSpell.id);
      }, () => resolveImmediateSpell(g, 1, chorus, { forcedCaster: g.avatars[1] }));
      expect(prompted).toEqual([1, 2]);
      expect(g.handSpells[1]).toEqual([oneSpell]);
      expect(g.handAtlas[2]).toEqual([twoSite]);
      expect(g.cemetery[1].map(card => card.id).sort()).toEqual([chorus.id, oneSite.id].sort());
      expect(g.cemetery[2].map(card => card.id)).toEqual([twoSpell.id]);
    } finally { random.mockRestore(); }
  });

  it('does not count itself even when the caster has no other cards to discard', async () => {
    const g = makeGame();
    const chorus = magic('chorus', 'Chorus of Condemnation', 1);
    const opponentCard = site('opponent-site', 'Only opponent card');
    g.handSpells[1].push(chorus);
    g.handAtlas[2].push(opponentCard);

    await withModalQueueForTest(request => {
      if (request.kind === 'confirm') request.resolve(true);
      else throw new Error(`No discard choice should be necessary: ${request.title}`);
    }, () => resolveImmediateSpell(g, 1, chorus, { forcedCaster: g.avatars[1] }));

    expect(g.cemetery[1].map(card => card.id)).toEqual([chorus.id]);
    expect(g.cemetery[2].map(card => card.id)).toEqual([opponentCard.id]);
    expect(g.log.some(line => line.includes('P1 discards'))).toBe(false);
  });
});
