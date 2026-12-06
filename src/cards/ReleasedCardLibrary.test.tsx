import React from 'react';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ReleasedCardLibrary, filterReleasedCards, releasedCardArtPresentation, type ReleasedCardEntry } from './ReleasedCardLibrary';

const entries: ReleasedCardEntry[] = [
  { definition: { name: 'Deep Snow', type: 'Site', rulesText: 'Trap (1) → Tap minions at target adjacent site.', imagePath: '/assets/Images/deep-snow.png', thresholds: { air: 1 } }, automation: 'ready' },
  { definition: { name: 'New Reference', type: 'Minion', rulesText: 'Stealth. Study this rules text.', imagePath: '/assets/Images/reference.png', cost: 2, attack: 3 }, automation: 'reference-only', note: 'Awaiting game automation.' },
  { definition: { name: 'Frost Mage', type: 'Avatar', rulesText: 'Encase a minion in ice.', imagePath: '/assets/Images/frost-mage.png' }, automation: 'ready' },
];

describe('released card search and automation filtering', () => {
  it('searches names and rules independently of automation status', () => {
    expect(filterReleasedCards(entries, '  stealth  ', 'all').map(entry => entry.definition.name)).toEqual(['New Reference']);
    expect(filterReleasedCards(entries, 'snow', 'ready').map(entry => entry.definition.name)).toEqual(['Deep Snow']);
    expect(filterReleasedCards(entries, 'snow', 'reference-only')).toEqual([]);
    expect(filterReleasedCards(entries, '', 'reference-only')).toHaveLength(1);
    expect(filterReleasedCards(entries, '', 'ready')).toHaveLength(2);
    expect(filterReleasedCards(entries, 'missing', 'all')).toEqual([]);
  });

  it('does not mutate the supplied release order or reference-only metadata', () => {
    const before = JSON.stringify(entries);
    expect(filterReleasedCards(entries, '', 'all')[1].definition.name).toBe('Frost Mage');
    expect(JSON.stringify(entries)).toBe(before);
  });
});

describe('released card artwork', () => {
  it('rotates portrait-stored Site art without clipping and leaves horizontal Site files unchanged', () => {
    expect(releasedCardArtPresentation('Site', { width: 744, height: 1039 })).toEqual({ landscape: true, rotate90: true, aspectRatio: 1039 / 744 });
    expect(releasedCardArtPresentation('Site', { width: 1039, height: 744 })).toEqual({ landscape: true, rotate90: false, aspectRatio: 1039 / 744 });
  });

  it.each(['Minion', 'Magic', 'Avatar', 'Artifact', 'Aura'])('does not rotate portrait %s cards', type => {
    expect(releasedCardArtPresentation(type, { width: 744, height: 1039 })).toEqual({ landscape: false, rotate90: false, aspectRatio: 744 / 1039 });
  });

  it('carries real original fallbacks after the optimized source on each image', () => {
    const markup = renderToStaticMarkup(<ReleasedCardLibrary entries={entries}
      resolveAssetSrc={source => `https://cdn.example/assets/optimized/${source.split('/').pop()}.webp`}
      resolveAssetFallbacks={source => [`https://cdn.example${source}`]} />);
    expect(markup).toContain('data-fallbacks="https://cdn.example/assets/Images/deep-snow.png"');
    expect(markup).toContain('data-card-art-layout="landscape"');
    expect(markup).toContain('data-card-art-rotation="90"');
    expect(markup).toContain('data-card-art-layout="portrait"');
  });
});

describe('released card reference UI', () => {
  it('explains reference-only availability and exposes inspect actions, never add/play actions', () => {
    const markup = renderToStaticMarkup(<ReleasedCardLibrary entries={entries} onClose={() => {}} />);
    expect(markup).toContain('3 released cards · 2 ready · 1 reference only');
    expect(markup).toContain('Reference-only cards can be inspected');
    expect(markup).toContain('aria-label="Inspect New Reference"');
    expect(markup).toContain('aria-label="Close card library"');
    expect(markup).not.toContain('Add to deck'); expect(markup).not.toContain('Cast card');
    expect(markup).toContain('aria-label="Card automation status"');
  });

  it('shows an actual 69-entry catalog count without hardcoding it or hiding reference cards', () => {
    const catalog = Array.from({ length: 69 }, (_, index) => ({ ...entries[index % entries.length], definition: { ...entries[index % entries.length].definition, name: `Card ${index}` } }));
    const markup = renderToStaticMarkup(<ReleasedCardLibrary entries={catalog} />);
    expect(markup).toContain('69 released cards');
    expect(markup).toContain('Showing 69 of 69 cards');
    expect(markup.match(/aria-label="Inspect Card /g)).toHaveLength(69);
  });

  it('keeps missing artwork identifiable by its card name', () => {
    const noArt: ReleasedCardEntry = { definition: { name: 'Readable without art', type: 'Minion', rulesText: 'Rules remain available.' }, automation: 'reference-only' };
    const markup = renderToStaticMarkup(<ReleasedCardLibrary entries={[noArt]} />);
    expect(markup).toContain('Artwork unavailable'); expect(markup).toContain('Readable without art');
    expect(markup).toContain('aria-label="Inspect Readable without art"');
  });

  it('uses one mobile-friendly content flow with touch controls and contained full-ratio art', () => {
    const css = readFileSync(new URL('./ReleasedCardLibrary.module.css', import.meta.url), 'utf8');
    expect(css).toContain('min-height: 44px'); expect(css).toContain('16px/1.4');
    expect(css).toContain('object-fit: contain'); expect(css).toContain('aspect-ratio: var(--card-art-ratio)');
    expect(css).toContain('color: #182017'); expect(css).toContain('@media (max-width: 560px)');
    expect(css).not.toContain('overflow-y: auto');
  });
});
