import { describe, expect, it, vi } from 'vitest';
import {
  availableMana, banishUnitInstance, beginTurnForTest, damageUnit, grantWard, handleUnitSummoned, killUnitDirect,
  startGameForTest, withModalQueueForTest, type Artifact, type Card, type Game, type PlayerId, type Token,
} from './App';
import { runSpell } from './abilities/spells';

function setup() {
  const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
    id, kind: 'Avatar', name: 'Sorcerer', code: 'SORCERER', life: 20, power: 1, element: 'Earth',
  });
  const g = startGameForTest({ avatars: { 1: { card: avatar('p1') }, 2: { card: avatar('p2') } },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } } });
  g.phase = 'Main'; g.turn = 1; g.turnNumber = 3;
  return g;
}

function unitCard(id: string, name: string, subTypes: string[] = []): Extract<Card, { kind: 'Unit' }> {
  return { id, name, subTypes, kind: 'Unit', element: 'Earth', cost: 1, threshold: {}, power: 2, spellcaster: undefined };
}

function addSite(g: Game, x: number, y: number) {
  return g.board[y][x].site = { id: `s${x}-${y}`, type: 'Site', name: 'Valley', controller: 1, elements: ['Earth'], isWater: false };
}

function minion(g: Game, name: string, x: number, y: number, pid: PlayerId, subTypes: string[] = [], power = 8) {
  if (!g.board[y][x].site) addSite(g, x, y);
  const card = unitCard(`card-${name}`, name, subTypes);
  const token: Token & { _srcCard: typeof card; _ownerPid?: PlayerId } = {
    id: name, name, x, y, player: pid, kind: 'Token', region: 'surface', tapped: false, damage: 0, carrying: [],
    power, element: 'Earth', subTypes, _srcCard: card,
  };
  g.board[y][x].units.push(token);
  return token;
}

function addArtifact(g: Game, name: string, x: number, y: number, carrier?: Token) {
  const art: Artifact = { id: name, kind: 'Artifact', name, owner: 1, player: carrier?.player ?? null,
    x, y, region: 'surface', carriedBy: carrier?.id ?? null };
  g.artifacts.push(art);
  if (carrier) carrier.carrying.push(art.id);
  else g.board[y][x].artifacts.push(art);
  return art;
}

describe('Phase 2 B-card effects', () => {
  it('has Bitten strike the chosen allied Evil, not automatically the first enemy Evil', async () => {
    const g = setup();
    const enemy = minion(g, 'Enemy Demon', 1, 1, 2, ['Demon']);
    const ally = minion(g, 'Allied Monster', 2, 2, 1, ['Monster']);
    const distant = minion(g, 'Distant Demon', 0, 0, 2, ['Demon']);
    const bitten = minion(g, 'Bitten', 2, 1, 1, ['Mortal'], 2);
    await withModalQueueForTest(req => {
      if (req.kind !== 'single') throw new Error(`Unexpected prompt: ${req.title}`);
      expect(req.options.map(opt => opt.value)).toEqual(expect.arrayContaining([ally.id, enemy.id]));
      expect(req.options.map(opt => opt.value)).not.toContain(distant.id);
      req.resolve(ally.id);
    }, async () => {
      handleUnitSummoned(g, 1, bitten, bitten._srcCard);
      await vi.waitFor(() => expect(ally.damage).toBe(2));
    });
    expect(enemy.damage).toBe(0);
  });

  it('raises an opposing Skeleton only when Bitten dies, based on controller rather than owner', () => {
    const g = setup();
    const banished = minion(g, 'Bitten', 2, 1, 1, ['Mortal']);
    banishUnitInstance(g, banished);
    expect(g.board[1][2].units).toHaveLength(0);
    const killed = minion(g, 'Bitten', 2, 1, 2, ['Mortal']);
    killed._ownerPid = 1;
    killUnitDirect(g, killed);
    expect(g.board[1][2].units).toEqual([expect.objectContaining({ name: 'Skeleton', player: 1 })]);
    expect(g.cemetery[1]).toContainEqual(expect.objectContaining({ name: 'Bitten' }));
  });

  it('fully heals Black Cat on each of its eight saves, then buries it on the ninth death', () => {
    const g = setup();
    const cat = minion(g, 'Black Cat', 2, 1, 1, ['Beast'], 3);
    for (let i = 0; i < 8; i++) {
      cat.damage = 1;
      damageUnit(g, cat, 3);
      expect(g.board[1][2].units).toContain(cat);
      expect(cat.damage).toBe(0);
      expect(g.cemetery[1]).toHaveLength(0);
    }
    damageUnit(g, cat, 3);
    expect(g.board[1][2].units).not.toContain(cat);
    expect(g.cemetery[1]).toContainEqual(expect.objectContaining({ name: 'Black Cat' }));
  });

  it('Black Mass with an opposing Haystack only searches and bottoms cards from the top three', async () => {
    const g = setup();
    Object.assign(addSite(g, 0, 0), { name: 'Haystack', controller: 2 });
    g.decks[1].spellbook = ['a','b','c','d','e','f','g','h'].map(id =>
      unitCard(id, id, ['a','d'].includes(id) ? ['Demon'] : ['Mortal']));
    await withModalQueueForTest(req => {
      if (req.kind === 'multi') {
        expect(req.options.map(o => o.value)).toEqual(['a']);
        req.resolve(['a']);
      } else if (req.kind === 'single') req.resolve(req.options[0].value);
      else throw new Error(req.title);
    }, () => runSpell(g, 1, { name: 'Black Mass', spellCode: 'BLACK_MASS' }, { kind: 'immediate' }));
    expect(g.handSpells[1].map(c => c.id)).toEqual(['a']);
    expect(g.decks[1].spellbook.map(c => c.id)).toEqual(['d','e','f','g','h','b','c']);
  });

  it('allows Black Mass to choose different Evil names and privately order the rest at the bottom', async () => {
    const g = setup();
    const make = (id: string, name = id, evil = false) => unitCard(id, name, evil ? ['Demon'] : ['Mortal']);
    g.decks[1].spellbook = [make('a', 'First Demon', true), make('aa', 'First Demon', true), make('b', 'Other Demon', true),
      make('c'), make('d'), make('e'), make('f'), make('outside', 'Not inspected', true)];
    await withModalQueueForTest(req => {
      expect(req.pid).toBe(1);
      if (req.kind === 'multi') {
        expect(req.options.map(opt => opt.value)).toEqual(['a', 'b']);
        req.resolve(['b']);
      } else if (req.kind === 'single') req.resolve(req.options[req.options.length - 1]?.value);
      else throw new Error(`Unexpected prompt: ${req.title}`);
    }, async () => {
      await expect(runSpell(g, 1, { name: 'Black Mass', spellCode: 'BLACK_MASS' }, { kind: 'immediate' })).resolves.toBe(true);
    });
    expect(g.handSpells[1].map(c => c.id)).toEqual(['b']);
    expect(g.decks[1].spellbook.map(c => c.id)).toEqual(['outside', 'f', 'e', 'd', 'c', 'aa', 'a']);
    expect(g.log.join(' ')).not.toContain('First Demon');
  });

  it.each([false, true])('grants Black Obelisk resources only while its Site is enabled (disabled=%s)', disabled => {
    const g = setup();
    const site = addSite(g, 2, 2);
    const source = minion(g, 'Freezing source', 3, 2, 2);
    if (disabled) Object.assign(site, { _hibernalFrozenBy: [{ sourceId: source.id }] });
    addArtifact(g, 'Black Obelisk', 2, 2);
    beginTurnForTest(g);
    expect(g.avatars[1].life).toBe(disabled ? 20 : 18);
    expect(availableMana(g, 1)).toBe(disabled ? 1 : 4);
  });

  it.each([false, true])('follows the Bleeding Skull bearer and uses life loss, not damage (carried=%s)', carried => {
    const g = setup();
    const bearer = minion(g, 'Bearer', 2, 1, 2);
    addArtifact(g, 'Bleeding Skull', 2, 1, carried ? bearer : undefined);
    grantWard(g.avatars[1], 1, g);
    killUnitDirect(g, minion(g, 'Dying minion', 2, 2, 2));
    expect(g.avatars[1].life).toBe(carried ? 19 : 20);
    expect(g.avatars[2].life).toBe(20);
    expect(g.log.some(line => line.includes('Ward saves'))).toBe(false);
  });
});
