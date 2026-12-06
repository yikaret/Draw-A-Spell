import release from '../data/releasedCards.json';
import previews from '../data/newCards.preview.json';

// MANUAL GUIDE: An imported card can appear in Latest Cards before it works in
// a match. Enable it for deckbuilding here only after its rules are implemented
// and tested. The list below adds to the previously enabled preview cards.
export const NEWLY_AUTOMATED_CARDS = [
  'Chart', 'Research', 'Ash of Effort',
  'A Yeti So Shy', 'Highgate Guide', 'Jussi Puffins', 'Myrmidons', 'Nanurluk',
  'Runeling', 'Slag Slug', 'Emberleaf Dryad', 'Reed Cord Measurer', 'Hailstriker',
  'Dust Devil', 'Gnarled Laborers',
  'Scoria', 'Tundra', 'Landslide',
  'Ancient Thaw', 'Arctic Fox', 'Avalanche', 'Bearserker', 'Flametongue Newt',
  'Frost Breath', 'Full-tilt Goliaths', 'Hibernal Legion', 'Humming Hummocks',
  'Jormungand', 'King Krakalak', 'Man-made Ice Age', 'None Survive the Sun',
  'Permafrost', 'Polar Shift', 'Rite of Eruption', 'Sissi Marksmen', 'Slide',
  'Stiff-pitch Witch', 'Stomping Mammoth', 'Sunspear Tribe', 'Swealand Longship',
  'Terraform', "Tusslin' Trolls", 'When the Peaks Fell',
] as const;
const ready = new Set([...previews.cards.map(entry => entry.definition.name), ...NEWLY_AUTOMATED_CARDS]);
export const RELEASED_CARD_LIBRARY = release.cards.map(entry => ({
  ...entry,
  automation: ready.has(entry.definition.name) ? 'ready' as const : 'reference-only' as const,
  note: ready.has(entry.definition.name)
    ? 'Available in the Deck Workshop with automated rules.'
    : 'Rules and artwork verified. Not available in normal decks until its special rules are automated and tested.',
}));
export const AUTOMATED_RELEASE_ROWS = RELEASED_CARD_LIBRARY.filter(entry => entry.automation === 'ready');
// Preserve already-playable reprints, while preferring the released face and rules.
export const RELEASED_REPRINT_ROWS = release.reprints;
export const RELEASED_CATALOG_AS_OF = release.asOf;
