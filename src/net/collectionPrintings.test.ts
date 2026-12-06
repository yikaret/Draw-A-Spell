import { describe, expect, it } from 'vitest';
import type { Card } from '../App';
import { applyCollectionPrintings, collectionPrintingSlugs, instantiateOnlineCardNames } from './collectionPrintings';
const current: Extract<Card, { kind: 'Unit' }> = { id: 'template', kind: 'Unit', name: 'Polar Bears', element: 'Water', spellcaster: false, cost: 3, threshold: { Water: 2 }, power: 3, subTypes: ['Beast'], setName: 'Frost Mage vs. Lavamancer', setCode: '008' };
const alpha = { ...current, id: 'alpha-template', cost: 2, power: 2, threshold: { Water: 1 }, setName: 'Alpha', setCode: 'alp', imageSlug: 'alp-polar_bears-b-s', image: '/assets/Images/alp-polar_bears-b-s.png' };
const library = new Map([[current.name.toLowerCase(), alpha]]);
describe('online physical card identity and verified Collection printings', () => {
  it('gives repeated names distinct physical card identities without mutating templates', () => {
    let id = 0;
    const cards = instantiateOnlineCardNames(['Polar Bears', 'Polar Bears'], () => current, () => `copy-${++id}`);
    expect(cards.map(c => c.id)).toEqual(['copy-1', 'copy-2']); expect(current.id).toBe('template');
    (cards[0] as any).threshold.Water = 99; expect((cards[1] as any).threshold.Water).toBe(2);
  });
  it('preserves mixed current and Alpha slots without accepting peer-provided rules or stats', () => {
    const slots = [{ ...current, id: 'one' }, { ...alpha, id: 'two', cost: 0, power: 999 }];
    const encoded = collectionPrintingSlugs(slots);
    expect(encoded).toEqual([null, alpha.imageSlug]);
    const decoded = applyCollectionPrintings(slots, JSON.parse(JSON.stringify(encoded)), library);
    expect(decoded[0]).toEqual(slots[0]); expect(decoded[1]).toMatchObject({ id: 'two', cost: 2, power: 2, threshold: { Water: 1 }, setName: 'Alpha' });
  });
  it('supports old clients with no printing field and does not turn ordinary reprints into Alpha', () => {
    expect(collectionPrintingSlugs([current])).toBeUndefined();
    expect(applyCollectionPrintings([current], undefined, library)).toEqual([current]);
  });
  it('rejects mismatched names, unknown printings and malformed slot lists', () => {
    expect(() => applyCollectionPrintings([current], [], library)).toThrow(/do not match/);
    expect(() => applyCollectionPrintings([current], ['alp-another_card-b-s'], library)).toThrow(/unavailable/);
    expect(() => applyCollectionPrintings([{ ...current, name: 'Bosk Troll' }], [alpha.imageSlug], library)).toThrow(/unavailable/);
    expect(() => instantiateOnlineCardNames(['Unknown'], () => null, () => 'x')).toThrow(/Missing cards/);
  });
});
