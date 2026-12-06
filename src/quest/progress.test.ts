import { describe, expect, it, vi } from 'vitest';
import {
  QUEST_LOOT_CHANCES,
  chooseQuestIdentity,
  createQuestProgress,
  createQuestRun,
  currentQuestEncounter,
  equipQuestCard,
  loadQuestProgress,
  recordQuestMinionDefeat,
  saveQuestProgress,
  settleQuestEncounter,
  tradeQuestCard,
} from './progress';

const ladder = [
  { id: 'gate', reward: 'Spire' },
  { id: 'frost', reward: 'Winter River' },
  { id: 'boss', reward: 'Lightning Bolt' },
] as const;

function memoryStorage() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
  };
}

describe('quest ladder progress', () => {
  it('keeps this mode local and scopes it separately for a guest and each local profile', () => {
    const storage = memoryStorage();
    const victory = settleQuestEncounter(createQuestProgress(), ladder, createQuestRun('gate'), 1);
    const profileProgress = equipQuestCard(victory.progress, 'Spire');
    storage.setItem('regular-decks', 'existing-decks');
    expect(saveQuestProgress('player-A', profileProgress, storage)).toBe(true);
    expect(saveQuestProgress(null, victory.progress, storage)).toBe(true);
    expect(loadQuestProgress('player-A', storage)).toEqual(profileProgress);
    expect(loadQuestProgress('player-B', storage)).toEqual(createQuestProgress());
    expect(loadQuestProgress(null, storage)).toEqual(victory.progress);
    expect(storage.getItem('regular-decks')).toBe('existing-decks');
  });

  it('falls back safely after corrupt saves or disabled storage', () => {
    const storage = memoryStorage();
    saveQuestProgress('player-A', createQuestProgress(), storage);
    const key = [...storage.data.keys()][0];
    storage.setItem(key, '{truncated');
    expect(loadQuestProgress('player-A', storage)).toEqual(createQuestProgress());
    const denied = {
      getItem: () => { throw new Error('denied'); },
      setItem: () => { throw new Error('denied'); },
    };
    expect(loadQuestProgress('player-A', denied)).toEqual(createQuestProgress());
    expect(saveQuestProgress('player-A', createQuestProgress(), denied)).toBe(false);
  });

  it('awards exactly once, refuses early bosses, and requires a sequential win', () => {
    const initial = createQuestProgress();
    const gate = createQuestRun('gate');
    expect(currentQuestEncounter(initial, ladder)?.id).toBe('gate');
    expect(settleQuestEncounter(initial, ladder, createQuestRun('boss'), 1).progress).toBe(initial);
    expect(settleQuestEncounter(initial, ladder, gate, null).progress).toBe(initial);
    expect(settleQuestEncounter(initial, ladder, gate, 2).progress).toBe(initial);
    expect(settleQuestEncounter(initial, ladder, gate, 'draw').progress).toBe(initial);
    const win = settleQuestEncounter(initial, ladder, gate, 1);
    expect(win).toMatchObject({
      advanced: true,
      awarded: ['Spire'],
      progress: {
        completed: ['gate'],
        collection: { Spire: 1 },
        lastVictory: { encounterId: 'gate', rewards: ['Spire'] },
      },
    });
    expect(win.progress).not.toBe(initial);
    expect(initial.collection).toEqual({});
    expect(settleQuestEncounter(win.progress, ladder, gate, 1)).toEqual({
      progress: win.progress, awarded: [], advanced: false,
    });
    expect(currentQuestEncounter(win.progress, ladder)?.id).toBe('frost');
  });

  it('only allows owned equipment and unlocks the identity choice after beating the boss', () => {
    const initial = createQuestProgress();
    expect(equipQuestCard(initial, 'Spire')).toBe(initial);
    expect(equipQuestCard(initial, '__proto__')).toBe(initial);
    expect(chooseQuestIdentity(initial, 'Pathfinder', ['Pathfinder'])).toBe(initial);
    const afterGate = settleQuestEncounter(initial, ladder, createQuestRun('gate'), 1).progress;
    const withSpire = equipQuestCard(afterGate, 'Spire');
    expect(withSpire.equippedCard).toBe('Spire');
    expect(equipQuestCard(withSpire, null).equippedCard).toBeNull();
    const afterFrost = settleQuestEncounter(withSpire, ladder, createQuestRun('frost'), 1).progress;
    expect(afterFrost.identityUnlocked).toBe(false);
    const afterBoss = settleQuestEncounter(afterFrost, ladder, createQuestRun('boss'), 1).progress;
    expect(afterBoss.identityUnlocked).toBe(true);
    expect(currentQuestEncounter(afterBoss, ladder)).toBeNull();
    expect(chooseQuestIdentity(afterBoss, 'Unlisted Avatar', ['Pathfinder'])).toBe(afterBoss);
    const discovered = chooseQuestIdentity(afterBoss, 'Pathfinder', ['Pathfinder']);
    const storage = memoryStorage();
    saveQuestProgress(null, discovered, storage);
    expect(loadQuestProgress(null, storage)).toMatchObject({
      identity: 'Pathfinder', identityUnlocked: true, equippedCard: 'Spire',
    });
  });
});

describe('quest loot rolls', () => {
  it('rolls only Elite and Unique minions once per physical card per run', () => {
    const run = createQuestRun('gate');
    const rng = vi.fn(() => 0);
    expect(recordQuestMinionDefeat(run, { cardId: '1', name: 'Snow Leopard', rarity: 'Ordinary' }, rng)).toBe(false);
    expect(recordQuestMinionDefeat(run, { cardId: '2', name: 'Spire Lich', rarity: 'Exceptional' }, rng)).toBe(false);
    expect(rng).not.toHaveBeenCalled();
    const elite = { cardId: '3', name: 'First Trophy', rarity: 'Elite' };
    expect(recordQuestMinionDefeat(run, elite, rng)).toBe(true);
    expect(recordQuestMinionDefeat(structuredClone(run), elite, rng)).toBe(false);
    expect(rng).toHaveBeenCalledTimes(1);
    const unique = { cardId: '4', name: 'Second Trophy', rarity: 'Unique' };
    expect(recordQuestMinionDefeat(run, unique, () => QUEST_LOOT_CHANCES.Unique)).toBe(false);
    expect(recordQuestMinionDefeat(run, unique, rng)).toBe(false);
    expect(recordQuestMinionDefeat(run, { ...unique, cardId: '5' }, () => 0.34)).toBe(true);
    expect(recordQuestMinionDefeat(run, { ...elite, cardId: '6' }, () => 0.20)).toBe(false);
    expect(recordQuestMinionDefeat(run, { ...elite, cardId: '7' }, () => 0.19)).toBe(true);
    expect(run.drops).toEqual(['First Trophy', 'Second Trophy', 'First Trophy']);
  });

  it('banks loot only if the player clears the encounter; retries start clean', () => {
    const initial = createQuestProgress();
    const run = createQuestRun('gate');
    recordQuestMinionDefeat(run, { cardId: 'loot', name: 'Spire', rarity: 'Elite' }, () => 0);
    expect(settleQuestEncounter(initial, ladder, run, 'draw').progress.collection).toEqual({});
    expect(settleQuestEncounter(initial, ladder, run, 2).progress.collection).toEqual({});
    const retry = createQuestRun('gate');
    expect(settleQuestEncounter(initial, ladder, retry, 1).progress.collection).toEqual({ Spire: 1 });
    expect(settleQuestEncounter(initial, ladder, run, 1).progress.collection).toEqual({ Spire: 2 });
  });
});

describe('quest merchant', () => {
  const stock = ['Lightning Bolt', 'Spire'];

  it('requires a win, a card you own, and a different card in stock', () => {
    const initial = createQuestProgress();
    expect(tradeQuestCard({ ...initial, collection: { Spire: 1 } }, 'Spire', 'Lightning Bolt', stock)).toEqual({
      ...initial, collection: { Spire: 1 },
    });
    const cleared = settleQuestEncounter(initial, ladder, createQuestRun('gate'), 1).progress;
    expect(tradeQuestCard(cleared, 'Unowned', 'Lightning Bolt', stock)).toBe(cleared);
    expect(tradeQuestCard(cleared, 'Spire', 'Not stocked', stock)).toBe(cleared);
    expect(tradeQuestCard(cleared, 'Spire', 'Spire', stock)).toBe(cleared);
  });

  it('trades exactly one copy once; unequips when the final copy is gone', () => {
    const progress = equipQuestCard(
      settleQuestEncounter(createQuestProgress(), ladder, createQuestRun('gate'), 1).progress,
      'Spire',
    );
    const traded = tradeQuestCard(progress, 'Spire', 'Lightning Bolt', stock);
    expect(traded).toMatchObject({ collection: { 'Lightning Bolt': 1 }, equippedCard: null, merchantUsed: true });
    expect(traded.collection).not.toHaveProperty('Spire');
    expect(progress).toMatchObject({ collection: { Spire: 1 }, merchantUsed: false, equippedCard: 'Spire' });
    expect(tradeQuestCard(traded, 'Lightning Bolt', 'Spire', stock)).toBe(traded);
  });

  it('keeps equipment when another copy remains and persists the spent trade', () => {
    const progress = {
      ...createQuestProgress(),
      completed: ['gate'],
      collection: { Spire: 2, 'Lightning Bolt': 1 },
      equippedCard: 'Spire',
    };
    const traded = tradeQuestCard(progress, 'Spire', 'Lightning Bolt', stock);
    expect(traded).toMatchObject({ collection: { 'Lightning Bolt': 2, Spire: 1 }, equippedCard: 'Spire', merchantUsed: true });
    const storage = memoryStorage();
    saveQuestProgress(null, traded, storage);
    expect(loadQuestProgress(null, storage)).toEqual(traded);
  });

  it('continues to load saves created before the merchant was available', () => {
    const storage = memoryStorage();
    const { merchantUsed: _merchantUsed, ...oldProgress } =
      settleQuestEncounter(createQuestProgress(), ladder, createQuestRun('gate'), 1).progress;
    saveQuestProgress(null, createQuestProgress(), storage);
    storage.setItem([...storage.data.keys()][0], JSON.stringify(oldProgress));
    expect(loadQuestProgress(null, storage)).toEqual({ ...oldProgress, merchantUsed: false });
  });
});
