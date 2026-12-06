import { describe, expect, it } from 'vitest';
import { deckBuildZoneAccepts, defaultDeckBuildZone, findDeckDropZone } from './deckWorkshopPlacement';

describe('workshop destination rules', () => {
  it.each([
    ['Avatar', 'avatar'], ['Site', 'atlas'], ['Spell', 'spellbook'],
    ['ArtifactCard', 'spellbook'], ['AuraCard', 'spellbook'], ['Unit', 'spellbook'],
  ] as const)('routes %s to %s or the optional collection', (kind, defaultZone) => {
    expect(defaultDeckBuildZone(kind)).toBe(defaultZone);
    for (const zone of ['avatar', 'atlas', 'spellbook', 'collection'] as const) {
      expect(deckBuildZoneAccepts(kind, zone)).toBe(zone === defaultZone || zone === 'collection');
    }
  });

  it('uses screen coordinates and ignores foreign or unknown drop zones', () => {
    const workbench = { contains: (node: unknown) => node === target };
    const target = { dataset: { deckDropZone: 'atlas' } };
    const surface = {
      elementFromPoint: (x: number, y: number) => x === 100 && y === 200
        ? { closest: () => target } as unknown as Element
        : x === 101 ? { closest: () => ({ dataset: { deckDropZone: 'avatar' } }) } as unknown as Element
          : null,
    };
    expect(findDeckDropZone(surface, workbench, 100, 200)).toBe('atlas');
    expect(findDeckDropZone(surface, workbench, 101, 200)).toBeNull();
    expect(findDeckDropZone(surface, workbench, 100, 201)).toBeNull();
    target.dataset.deckDropZone = 'constructor';
    expect(findDeckDropZone(surface, workbench, 100, 200)).toBeNull();
  });
});
