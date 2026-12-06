import { describe, expect, it } from 'vitest';
import {
  forcePlaceSite,
  playUnitFromHand,
  resolveImmediateSpell,
  resolvePendingPlayOnCell,
  startGameForTest,
  withLiveGameProviderForTest,
  withModalQueueForTest,
  type Card,
  type Game,
} from './App';
import { registerSpell } from './abilities/spells';

const table = (name: 'Enchantress' | 'Sparkmage') => {
  const code = name === 'Enchantress' ? 'ENCHANTRESS' : 'SPARKMAGE';
  const game = startGameForTest({
    avatars: {
      1: { card: { id: 'p1', name, code, kind: 'Avatar', element: 'Air', life: 20, power: 1 } },
      2: { card: { id: 'p2', name, code, kind: 'Avatar', element: 'Air', life: 20, power: 1 } },
    },
    decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
  });
  game.phase = 'Main';
  for (const pid of [1, 2] as const) {
    const { x, y } = game.avatars[pid];
    forcePlaceSite(game, pid, x, y, { kind: 'Site', id: `air-${pid}`, name: 'Test Air Site', elements: ['Air'] });
  }
  return game;
};
const magic = (id: string): Extract<Card, { kind: 'Spell' }> => ({
  id, kind: 'Spell', name: id, element: 'Air', cost: 0, threshold: { Air: 1 }, spellCode: id,
});
const modals = <T,>(game: Game, go: () => T | Promise<T>, inspect?: (title: string, pid: number | undefined) => void) =>
  withLiveGameProviderForTest(game, () => withModalQueueForTest(req => {
    inspect?.(req.title, req.pid);
    if (req.kind === 'confirm') req.resolve(true);
    else if (req.kind === 'single') req.resolve(req.options.find(opt => !opt.disabled)?.value ?? null);
    else if (req.kind === 'alert') req.resolve();
    else throw new Error(`Unexpected prompt ${req.title}`);
  }, go));
const allUnits = (game: Game) => game.board.flatMap(row => row.flatMap(cell => cell.units));
const auraFor = (game: Game, pid: 1 | 2) => ({
  id: `old-aura-${pid}`,
  name: `Test Aura ${pid}`,
  player: pid,
  kind: 'Aura' as const,
  cost: 1,
  threshold: {},
  element: 'Air' as const,
  shape: 'single' as const,
  anchor: { x: game.avatars[pid].x, y: game.avatars[pid].y },
});

describe('real spell casts dispatch Avatar hooks', () => {
  it.each([1, 2] as const)('resolves P%s Enchantress animation after cast confirmation and before targeted Magic', async (pid) => {
    const g = table('Enchantress');
    const opponent = (pid === 1 ? 2 : 1) as 1 | 2;
    g.turn = pid;
    const aura = auraFor(g, opponent);
    g.auras.push(aura);
    const card = magic(`MIRROR_TIMING_${pid}`);
    g.handSpells[pid].push(card);
    (g as any)._pendingPlay = { pid, cardId: card.id, forcedCasterId: g.avatars[pid].id };
    const trace: string[] = [];
    registerSpell({
      code: card.spellCode!,
      targeting: 'click-tile',
      resolve() {
        trace.push('Resolve Magic');
        expect(g.auras.some(existing => existing.id === aura.id)).toBe(false);
        expect(allUnits(g)).toContainEqual(expect.objectContaining({ name: aura.name, player: opponent }));
        return true;
      },
    });
    const { x, y } = g.avatars[opponent];
    await modals(g, () => resolvePendingPlayOnCell(g, x, y), (title, chooser) => {
      trace.push(title);
      if (title === 'Enchantress') expect(chooser).toBe(pid);
    });
    expect(trace).toEqual(['Confirm Spell Cast', 'Enchantress', 'Resolve Magic']);
    expect(g.cemetery[pid].map(entry => entry.id)).toContain(card.id);
  });

  it('reverts only the provisional animation if Magic resolution is cancelled', async () => {
    const g = table('Enchantress');
    const aura = auraFor(g, 2);
    g.auras.push(aura);
    const card = magic('MIRROR_CANCELLED_MAGIC');
    g.handSpells[1].push(card);
    registerSpell({ code: card.spellCode!, targeting: 'none', resolve: () => false });
    await modals(g, () => resolveImmediateSpell(g, 1, card, { forcedCaster: g.avatars[1] }));
    expect(g.auras).toEqual([aura]);
    expect(allUnits(g).some(unit => unit.name === aura.name)).toBe(false);
    expect(g.handSpells[1]).toContain(card);
    expect(g.cemetery[1]).toHaveLength(0);
  });

  it.each(['ArtifactCard', 'AuraCard', 'Unit'] as const)('animates an existing aura before a cast %s enters the Realm', async (kind) => {
    const g = table('Enchantress');
    const old = auraFor(g, 2);
    g.auras.push(old);
    const { x, y } = g.avatars[1];
    const base = { id: `mirror-probe-${kind}`, name: `Test ${kind}`, cost: 0, element: 'Air' as const };
    const card: Card = kind === 'Unit' ? { ...base, kind, threshold: {}, spellcaster: false, power: 1 }
      : kind === 'AuraCard' ? { ...base, kind, threshold: {} } : { ...base, kind };
    g.handSpells[1].push(card);
    const play = { pid: 1, cardId: card.id, region: 'surface' };
    if (kind === 'Unit') (g as any)._pendingUnitMode = play;
    else (g as any)._pendingPlay = play;
    const isInRealm = () => kind === 'Unit' ? allUnits(g).some(unit => unit.name === card.name && unit.player === 1)
      : kind === 'AuraCard' ? g.auras.some(aura => aura.name === card.name && aura.player === 1)
        : g.artifacts.some(artifact => artifact.name === card.name && artifact.owner === 1);
    let reactions = 0;
    await modals(g, () => kind === 'Unit' ? playUnitFromHand(g, 1, x, y, 'surface')
      : resolvePendingPlayOnCell(g, kind === 'AuraCard' ? 1 : x, kind === 'AuraCard' ? 1 : y), (title, pid) => {
      if (title === 'Enchantress') {
        expect(pid).toBe(1);
        expect(isInRealm()).toBe(false);
        reactions++;
      }
    });
    expect(reactions).toBe(1);
    expect(isInRealm()).toBe(true);
    expect(allUnits(g)).toContainEqual(expect.objectContaining({ name: old.name, player: 2 }));
  });

  it('counts targeted, immediate, minion, and aura Air thresholds once each for the casting Sparkmage', async () => {
    const g = table('Sparkmage');
    const pid = 2;
    g.turn = pid;
    const { x, y } = g.avatars[pid];
    const castAt = async (card: Card, tx = x, ty = y) => {
      g.handSpells[pid].push(card);
      (g as any)._pendingPlay = { pid, cardId: card.id, forcedCasterId: g.avatars[pid].id };
      await modals(g, () => resolvePendingPlayOnCell(g, tx, ty));
    };
    const targeted = magic('MIRROR_SPARK_TARGETED');
    const immediate = magic('MIRROR_SPARK_IMMEDIATE');
    registerSpell({ code: targeted.spellCode!, targeting: 'click-tile', resolve: () => true });
    registerSpell({ code: immediate.spellCode!, targeting: 'none', resolve: () => true });
    await castAt(targeted);
    g.handSpells[pid].push(immediate);
    await modals(g, () => resolveImmediateSpell(g, pid, immediate, { forcedCaster: g.avatars[pid] }));
    expect((g as any)._sparkmageAirSum).toEqual({ 1: 0, 2: 2 });

    const unit: Extract<Card, { kind: 'Unit' }> = { id: 'spark-minion', name: 'Spark Test Minion', kind: 'Unit', element: 'Air', cost: 0, threshold: { Air: 1 }, power: 1, spellcaster: false };
    g.handSpells[pid].push(unit);
    (g as any)._pendingUnitMode = { pid, cardId: unit.id, region: 'surface' };
    await modals(g, () => playUnitFromHand(g, pid, x, y, 'surface'));
    const aura: Extract<Card, { kind: 'AuraCard' }> = { id: 'spark-aura', name: 'Spark Test Aura', kind: 'AuraCard', cost: 0, threshold: { Air: 1 }, element: 'Air' };
    await castAt(aura, 1, 1);
    expect(allUnits(g)).toContainEqual(expect.objectContaining({ name: unit.name, player: pid }));
    expect(g.auras).toContainEqual(expect.objectContaining({ name: aura.name, player: pid }));
    expect((g as any)._sparkmageAirSum).toEqual({ 1: 0, 2: 4 });
  });
});
