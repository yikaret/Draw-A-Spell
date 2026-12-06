import { describe, expect, it } from 'vitest';
import { getSpellAbility } from '../abilities/spells';
import { mapRowToCard, previewRowWithDiagram } from '../App';
import { AUTOMATED_RELEASE_ROWS, NEWLY_AUTOMATED_CARDS, RELEASED_CARD_LIBRARY, RELEASED_REPRINT_ROWS } from './releasedCatalog';

describe('released catalog and automation boundary', () => {
  it('contains all 69 released faces with implemented abilities available for play', () => {
    expect(RELEASED_CARD_LIBRARY).toHaveLength(69);
    expect(RELEASED_CARD_LIBRARY.every(entry => entry.automation === 'ready')).toBe(true);
    expect(new Set(NEWLY_AUTOMATED_CARDS).size).toBe(NEWLY_AUTOMATED_CARDS.length);
    for (const name of NEWLY_AUTOMATED_CARDS) expect(RELEASED_CARD_LIBRARY.find(entry => entry.definition.name === name)?.automation, name).toBe('ready');
  });
  it('maps every ready entry into a real engine card and registers every new Magic effect', () => {
    for (const entry of AUTOMATED_RELEASE_ROWS) {
      const card = mapRowToCard(previewRowWithDiagram(entry))!;
      expect(card, entry.definition.name).not.toBeNull();
      expect(card.image).toContain('/assets/Images/008-');
      if (card.kind === 'Spell') expect(getSpellAbility(card.spellCode!), card.name).toBeDefined();
    }
  });
  it('uses clean Sulfur Vents artwork and keeps the independently verified printed discrepancies', () => {
    const sulfur = RELEASED_CARD_LIBRARY.find(entry => entry.definition.name === 'Sulfur Vents')!;
    expect(sulfur.definition.imagePath).toBe('/assets/Images/008-sulfur_vents-pd-s.png');
    expect(RELEASED_CARD_LIBRARY.find(entry => entry.definition.name === 'Runeling')!.definition.rarity).toBe('Exceptional');
    expect(RELEASED_CARD_LIBRARY.find(entry => entry.definition.name === 'Deep Snow')!.definition.rulesText).toContain('target adjacent site');
  });
  it('maps Nanurluk’s released printing to a Spirit Beast in the game', () => {
    const printing = AUTOMATED_RELEASE_ROWS.find(entry => entry.definition.name === 'Nanurluk')!;
    const card = mapRowToCard(previewRowWithDiagram(printing));
    expect(card).toMatchObject({ kind: 'Unit', subTypes: ['Spirit', 'Beast'] });
  });
  it('retains damage diagrams when overriding old Fireball and Southpaw previews with released data', () => {
    const fireball = RELEASED_REPRINT_ROWS.find(entry => entry.definition.name === 'Fireball')!;
    expect(previewRowWithDiagram(fireball).rulesText).toContain('[2 | 4 | 2]');
    const southpaw = AUTOMATED_RELEASE_ROWS.find(entry => entry.definition.name === 'Southpaw Dyrodor')!;
    expect(previewRowWithDiagram(southpaw).rulesText).toContain('[3 | 2 | 1]');
    const king = AUTOMATED_RELEASE_ROWS.find(entry => entry.definition.name === 'King Krakalak')!;
    expect(previewRowWithDiagram(king).rulesText).toContain('[3 | 5 | 3]');
    const rite = AUTOMATED_RELEASE_ROWS.find(entry => entry.definition.name === 'Rite of Eruption')!;
    expect(previewRowWithDiagram(rite).rulesText).toContain('[1 | 3 | 1]');
    const breath = AUTOMATED_RELEASE_ROWS.find(entry => entry.definition.name === 'Frost Breath')!;
    expect(previewRowWithDiagram(breath).rulesText).toContain('[1 | 2 | 1]');
  });
});
