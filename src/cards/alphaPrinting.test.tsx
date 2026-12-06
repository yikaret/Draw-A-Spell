import React from 'react';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { alphaBeastPrintingFromRow, ancientThawCard, buildPlayablePoolRows, normalizePoolRows } from '../App';
import { AlphaCollectionButton } from './AlphaCollectionButton';

type PoolRow = Parameters<typeof alphaBeastPrintingFromRow>[0];
const fixture = (): PoolRow => ({
  name: 'Historical Beast', type: 'Minion', elements: 'Water', subTypes: ['Beast'],
  cost: 9, attack: 9, defence: 9, rulesText: 'Current reprint text.', imageSlug: '008-historical_beast-pd-s',
  sets: [{ name: 'Alpha', metadata: { type: 'Minion', rarity: 'Ordinary', cost: 2, attack: 2, defence: 3, thresholds: { water: 1 }, rulesText: 'Submerge' },
    variants: [{ slug: 'alp-historical_beast-b-f', finish: 'Foil', typeText: 'Ordinary Beasts' }, { slug: 'alp-historical_beast-b-s', finish: 'Standard', typeText: 'Ordinary Beasts' }] }],
});

describe('genuine Alpha Beast collection printings', () => {
  it('extracts original metadata and nonfoil artwork without relabeling or mutating a current reprint', () => {
    const row = fixture(), before = structuredClone(row);
    const alpha = alphaBeastPrintingFromRow(row)!;
    expect(alpha).toMatchObject({ name: row.name, cost: 2, power: 2, atk: 2, def: 3, text: 'Submerge', threshold: { Water: 1 }, submerge: true,
      setName: 'Alpha', setCode: 'alp', imageSlug: 'alp-historical_beast-b-s', image: '/assets/Images/alp-historical_beast-b-s.png' });
    expect(alpha).toEqual(alphaBeastPrintingFromRow(row));
    expect(row).toEqual(before); expect(ancientThawCard(alpha)).not.toBeNull();
    alpha.threshold.Water = 99; expect(row.sets![0].metadata!.thresholds!.water).toBe(1);
  });
  it.each(['no-alpha', 'beta-fake', 'foil-only', 'not-beast', 'not-minion', 'missing-stats'])('does not offer an invalid printing: %s', mode => {
    const row = fixture();
    if (mode === 'no-alpha') row.sets = [];
    if (mode === 'beta-fake') row.sets![0].name = 'Beta';
    if (mode === 'foil-only') row.sets![0].variants = row.sets![0].variants!.filter(v => v.finish === 'Foil');
    if (mode === 'not-beast') { row.subTypes = ['Mortal']; row.sets![0].variants!.forEach(v => { v.typeText = 'Ordinary Mortals'; }); }
    if (mode === 'not-minion') row.sets![0].metadata!.type = 'Artifact';
    if (mode === 'missing-stats') row.sets![0].metadata!.cost = null;
    expect(alphaBeastPrintingFromRow(row)).toBeNull();
  });
  it('uses the actual official Alpha Polar Bears printing with 2 cost, 2 power and Water 1, before current release overrides', () => {
    const pool = JSON.parse(readFileSync(new URL('../../public/cards.sorcery.pool.json', import.meta.url), 'utf8'));
    const row = normalizePoolRows(pool).find(entry => entry.name === 'Polar Bears')!;
    const alpha = alphaBeastPrintingFromRow(row)!;
    expect(alpha).toMatchObject({ cost: 2, power: 2, threshold: { Water: 1 }, setName: 'Alpha', setCode: 'alp', imageSlug: 'alp-polar_bears-b-s' });
    expect(alpha.text).toBe(row.sets!.find(set => set.name === 'Alpha')!.metadata!.rulesText);
    expect(readFileSync(new URL(`../../public${alpha.image}`, import.meta.url)).byteLength).toBeGreaterThan(0);
    const current = buildPlayablePoolRows([{ ...row, sets: structuredClone(row.sets) }]);
    expect(alphaBeastPrintingFromRow(row)).toEqual(alpha);
    expect(current.find(entry => entry.name === 'Polar Bears')).toBeDefined();
  });
  it('only renders an explicit Alpha Collection action when a verified Alpha card is available', () => {
    expect(renderToStaticMarkup(<AlphaCollectionButton onAdd={() => {}} />)).toBe('');
    const alphaCard = alphaBeastPrintingFromRow(fixture())!;
    const markup = renderToStaticMarkup(<AlphaCollectionButton alphaCard={alphaCard} onAdd={() => {}} />);
    expect(markup).toContain('+ Alpha Collection'); expect(markup).toContain('Add one Alpha Historical Beast to Collection');
    expect(markup).toContain('class="lobby-btn is-subtle deck-workshop__collection-add"');
    const blocked = renderToStaticMarkup(<AlphaCollectionButton alphaCard={alphaCard} disabled onAdd={() => {}} />);
    expect(blocked).toContain('disabled=""');
  });
});
