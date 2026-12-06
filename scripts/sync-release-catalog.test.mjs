import { describe, expect, it } from 'vitest';
import { readFile } from 'node:fs/promises';
import { buildReleasedCatalog, cardKey, readPublicImageIndex, releasedDefinition } from './sync-release-catalog.mjs';

describe('official released catalog import', () => {
  it('reads public folder identifiers without evaluating page scripts', () => {
    const html = '<div id="entry-abc_123"><a>file</a><div class="flip-entry-title">008-test-pd-s.png</div></div>';
    expect(readPublicImageIndex(html).get('008-test-pd-s.png')).toBe('abc_123');
    expect(cardKey("Man-made Ice Age")).toBe(cardKey('Man-made Ice-Age'));
  });
  it('separates Site affinity production from ability text and preserves mixed primary colors', () => {
    const engine = { type: 'Site', rarity: 'Exceptional', elements: ['Fire'], fire: 2, subtypes: [], umbrellas: [], rules: '(F)(F)(F) — do something', cost: null, attack: null, defense: null };
    const row = releasedDefinition({ name: 'Test', engine }, { slug: '008-test-pd-s' });
    expect(row.elements).toBe('Fire, Fire'); expect(row.thresholds).toEqual({ fire: 2 });
    const unit = releasedDefinition({ name: 'Mixed', engine: { ...engine, type: 'Minion', fire: 1, earth: 1, elements: ['Earth', 'Fire'], attack: 2 } }, { slug: '008-mixed-pd-s' });
    expect(unit.element).toBe('Earth'); expect(unit.elements).toBe('Earth, Fire');
  });
  it('rejects incomplete or missing official data before replacing the catalog', () => {
    expect(() => buildReleasedCatalog([], new Map(), {}, '2026-11-19')).toThrow(/incomplete/);
  });
  it('keeps Nanurluk’s printed Spirit and Beast subtypes without inventing a Bear subtype', () => {
    const engine = {
      type: 'Minion', rarity: 'Unique', elements: ['Water'], water: 3,
      subtypes: ['Spirit'], umbrellas: [], rules: 'Has Charge if there are Bears or sites in your cemetery.',
      cost: 6, attack: 6, defense: null,
    };
    const printing = { slug: '008-nanurluk-pd-s' };
    expect(releasedDefinition({ name: 'Nanurluk', engine }, printing).subTypes).toEqual(['Spirit', 'Beast']);
    expect(releasedDefinition({ name: 'Other Spirit', engine }, printing).subTypes).toEqual(['Spirit']);
    expect(releasedDefinition({ name: 'Nanurluk', engine: { ...engine, umbrellas: ['Beast'] } }, printing).subTypes)
      .toEqual(['Spirit', 'Beast']);
  });
  it('ships all 69 complete released faces and 51 reprints with public image provenance', async () => {
    const catalog = JSON.parse(await readFile(new URL('../src/data/releasedCards.json', import.meta.url), 'utf8'));
    expect(catalog.cards).toHaveLength(69); expect(catalog.reprints).toHaveLength(51);
    expect(new Set(catalog.cards.map(entry => cardKey(entry.definition.name))).size).toBe(69);
    for (const entry of [...catalog.cards, ...catalog.reprints]) {
      expect(entry.sourceImageUrl).toMatch(/^https:\/\/drive\.google\.com\/uc\?export=download&id=[A-Za-z0-9_-]+$/);
      expect(entry.definition.imagePath).toMatch(/^\/assets\/Images\/008-[a-z0-9_-]+\.png$/);
    }
  });
});
