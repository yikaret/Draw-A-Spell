import { describe, expect, it } from 'vitest';
import { CHAMPIONSHIP_MATCHUPS } from './catalog';
import {
  championshipDeckCounts, championshipSourceHref, createChampionshipLaunch,
  parseChampionshipOpeningSeed, seededChampionshipShuffle,
} from './model';
import { studyTestMatchup, studyTestPool } from './testFixtures';

const prepare = (options: Partial<Parameters<typeof createChampionshipLaunch>[0]> = {}) => createChampionshipLaunch({
  matchup: studyTestMatchup, cardPool: studyTestPool, mode: 'play', openingSeed: 42, ...options,
});

describe('championship study deck preparation', () => {
  it('uses exact source counts, preserves Avatar collections, and gives every copy an independent identity', () => {
    const before = JSON.stringify({ studyTestMatchup, studyTestPool });
    const result = prepare();
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const deck = result.request.setup.decks[1];
    expect(deck.atlas).toHaveLength(4); expect(deck.spellbook).toHaveLength(4);
    expect(deck.collection).toHaveLength(1); expect(deck.collection![0].kind).toBe('Avatar');
    expect(new Set([...deck.atlas, ...deck.spellbook, ...deck.collection!, deck.avatar!].map(card => card.id)).size).toBe(10);
    expect(result.request.verifiedDeckSpecs[1]).toEqual(studyTestMatchup.finalists[0].deck);
    expect(JSON.stringify({ studyTestMatchup, studyTestPool })).toBe(before);
    (deck.spellbook.find(card => card.name === 'Apprentice Wizard') as any).threshold.Earth = 9;
    expect((studyTestPool.find(card => card.name === 'Apprentice Wizard') as any).threshold.Earth).toBe(1);
  });

  it('retains the selected finalist opening order when swapping seats rather than inventing different lists', () => {
    const watch = prepare({ mode: 'watch' });
    const play = prepare({ finalistIndex: 1 });
    if (!watch.ok || !play.ok) throw new Error('Fixture could not be prepared');
    expect(watch.request.playerTypes).toEqual({ 1: 'cpu', 2: 'cpu' });
    expect(play.request.playerTypes).toEqual({ 1: 'human', 2: 'cpu' });
    expect(play.request.finalistsInSeatOrder[1].name).toBe('Test Player B');
    expect(play.request.setup.decks[1]).toEqual(watch.request.setup.decks[2]);
    expect(play.request.setup.decks[2]).toEqual(watch.request.setup.decks[1]);
  });

  it('prepares the same opening order for the same seed without sharing mutable card instances', () => {
    const first = prepare(), second = prepare();
    if (!first.ok || !second.ok) throw new Error('Fixture could not be prepared');
    expect(first.request.setup).toEqual(second.request.setup);
    expect(first.request.setup.decks[1].atlas[0]).not.toBe(second.request.setup.decks[1].atlas[0]);
    expect(first.request.openingSeed).toBe(42);
  });

  it('does not mutate input arrays and uses the seed for a genuine Fisher-Yates shuffle', () => {
    const cards = Array.from({ length: 30 }, (_, index) => index);
    const before = [...cards];
    expect(seededChampionshipShuffle(cards, 12)).toEqual(seededChampionshipShuffle(cards, 12));
    expect(seededChampionshipShuffle(cards, 12)).not.toEqual(seededChampionshipShuffle(cards, 13));
    expect(seededChampionshipShuffle(cards, 0).sort((a, b) => a - b)).toEqual(before);
    expect(cards).toEqual(before);
  });

  it.each([-1, NaN, Infinity, 1.5, 4294967296])('rejects invalid seed %s', openingSeed => {
    expect(prepare({ openingSeed }).ok).toBe(false);
  });

  it.each([-1, 0, 1.5, 101])('does not silently repair invalid count %s', count => {
    const matchup = structuredClone(studyTestMatchup);
    (matchup.finalists[0].deck.atlas as { name: string; count: number }[])[0].count = count;
    const result = prepare({ matchup });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(' ')).toContain('Invalid card count');
  });

  it('blocks missing cards instead of substituting or omitting part of a published decklist', () => {
    const result = prepare({ cardPool: studyTestPool.filter(card => card.name !== 'Valley') });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors.join(' ')).toContain('Card “Valley” is not available');
  });

  it('blocks main-deck zone errors and missing Avatars', () => {
    const matchup = structuredClone(studyTestMatchup);
    matchup.finalists[0].deck.avatar = 'Missing Avatar';
    (matchup.finalists[0].deck.atlas as { name: string; count: number }[]).push({ name: 'Lightning Bolt', count: 1 });
    (matchup.finalists[0].deck.spellbook as { name: string; count: number }[]).push({ name: 'Necromancer', count: 1 });
    const result = prepare({ matchup });
    expect(result.ok).toBe(false);
    if (!result.ok) { expect(result.errors.join(' ')).toContain('Missing Avatar'); expect(result.errors.join(' ')).toContain('wrong deck zone'); }
  });

  it('requires a safe decklist provenance link before launch', () => {
    const matchup = structuredClone(studyTestMatchup);
    matchup.finalists[0].deckSource.url = 'javascript:alert(1)';
    expect(prepare({ matchup }).ok).toBe(false);
  });
});

describe('seed input and source links', () => {
  it('accepts zero and the unsigned maximum but not fractions, exponents or blank input', () => {
    expect(parseChampionshipOpeningSeed('0')).toBe(0);
    expect(parseChampionshipOpeningSeed(' 4294967295 ')).toBe(4294967295);
    for (const input of ['', ' ', '-1', '1.2', '1e3', '4294967296', 'not-a-seed']) expect(parseChampionshipOpeningSeed(input)).toBeUndefined();
  });

  it('only adds a provided verified YouTube timestamp, never guesses one', () => {
    expect(championshipSourceHref({ label: 'Broadcast', url: 'https://www.youtube.com/watch?v=actual' })).toBe('https://www.youtube.com/watch?v=actual');
    expect(championshipSourceHref({ label: 'Broadcast', url: 'https://www.youtube.com/watch?v=actual', timestampSeconds: 132 })).toBe('https://www.youtube.com/watch?v=actual&t=132');
    for (const url of ['javascript:alert(1)', 'http://example.com', 'https://user:password@example.com', 'bad-url']) expect(championshipSourceHref({ label: 'Unsafe', url })).toBeUndefined();
  });
});

describe('verified 2026 finals catalog', () => {
  it('preserves both official frozen submissions and the special Imposter Avatar collection', () => {
    const final = CHAMPIONSHIP_MATCHUPS[0];
    expect(final.finalists.map(finalist => finalist.name)).toEqual(['Benjamin W', 'Christian J']);
    expect(final.finalists.map(finalist => finalist.deck.avatar)).toEqual(['Imposter', 'Necromancer']);
    for (const finalist of final.finalists) expect(championshipDeckCounts(finalist.deck)).toEqual({ atlas: 30, spellbook: 60, collection: 10 });
    expect(final.finalists[0].deck.collection!.map(card => card.name)).toContain('Interrogator');
    expect(final.sources!.some(source => source.url === 'https://www.youtube.com/watch?v=nIvqOMrVc0M')).toBe(true);
    expect(final.sources!.every(source => source.timestampSeconds === undefined)).toBe(true);
  });

  it('keeps six concise, caption-derived lessons with exact broadcast timestamps', () => {
    const final = CHAMPIONSHIP_MATCHUPS[0];
    const moments = final.studyMoments!;
    expect(moments).toHaveLength(6);
    expect(moments.map(moment => moment.source.timestampSeconds)).toEqual([11311, 11540, 11794, 12979, 13514, 13752]);
    for (const moment of moments) {
      expect(championshipSourceHref(moment.source)).toBe(`https://www.youtube.com/watch?v=nIvqOMrVc0M&t=${moment.source.timestampSeconds}`);
      expect(moment.question).toMatch(/\?$/);
    }
    const words = moments.flatMap(moment => [moment.summary, moment.question]).join(' ').split(/\s+/);
    expect(words.length).toBeLessThan(180);
    expect(final.notes).toContain('Automatic finals captions were reviewed');
    expect(final.notes).toContain('no full replay or hidden-information record has been verified');
  });
});
