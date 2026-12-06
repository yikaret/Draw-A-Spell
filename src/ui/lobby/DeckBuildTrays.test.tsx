import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { DeckBuildContents, DeckBuildTargets, type DeckBuildZone } from './DeckBuildTrays';

const counts = { avatar: 1, atlas: 16, spellbook: 36, collection: 2 };
const zones = ['avatar', 'atlas', 'spellbook', 'collection'] as const;

function target(markup: string, zone: DeckBuildZone) {
  return markup.match(new RegExp(`<button[^>]*data-deck-drop-zone="${zone}"[^>]*>.*?</button>`))?.[0];
}

describe('deck builder trays', () => {
  it('keeps all four named destinations available as buttons and exposes the selected section', () => {
    const markup = renderToStaticMarkup(
      <DeckBuildTargets counts={counts} selectedZone="atlas" contentsId="deck-contents" onSelectZone={vi.fn()} />,
    );
    for (const zone of zones) {
      const button = target(markup, zone);
      expect(button).toContain('aria-controls="deck-contents"');
      expect(button).toContain(`aria-pressed="${zone === 'atlas'}"`);
      expect(button).toContain(`class="deck-trays__target-count">${counts[zone]}</span>`);
    }
    expect(markup).not.toContain('data-drop-state');
  });

  it('distinguishes eligible, hovered and incompatible targets without disabling keyboard controls', () => {
    const markup = renderToStaticMarkup(
      <DeckBuildTargets
        counts={counts}
        selectedZone={null}
        eligibleZones={['atlas', 'collection']}
        hoveredZone="atlas"
        contentsId="deck-contents"
        onSelectZone={vi.fn()}
      />,
    );
    expect(target(markup, 'atlas')).toContain('data-drop-state="over"');
    expect(target(markup, 'collection')).toContain('data-drop-state="eligible"');
    expect(target(markup, 'avatar')).toContain('data-drop-state="unavailable"');
    expect(target(markup, 'spellbook')).toContain('data-drop-state="unavailable"');
    expect(markup).not.toContain('disabled');
  });

  it('keeps copy controls beside each labelled card and omits the duplicate action when unavailable', () => {
    const markup = renderToStaticMarkup(
      <DeckBuildContents
        zone="spellbook"
        id="deck-contents"
        entries={[
          { id: '1', name: 'Lightning Bolt', count: 3, onAdd: vi.fn(), onRemove: vi.fn(), thumbnail: <span>Art</span> },
          { id: '2', name: 'Siege Ballista', count: 1, onRemove: vi.fn() },
        ]}
      />,
    );
    expect(markup).toContain('aria-label="Spellbook cards"');
    expect(markup).toContain('id="deck-contents-heading">Spellbook');
    expect(markup).toContain('3 copies');
    expect(markup).toContain('Art');
    expect(markup).toContain('Remove one Lightning Bolt from Spellbook');
    expect(markup).toContain('Add one Lightning Bolt to Spellbook');
    expect(markup).toContain('Remove one Siege Ballista from Spellbook');
    expect(markup).not.toContain('Add one Siege Ballista');
  });

  it('keeps an accessible target for the controls when collapsed, without rendering card rows', () => {
    const markup = renderToStaticMarkup(
      <DeckBuildContents zone={null} id="deck-contents" entries={[{ id: '1', name: 'Lightning Bolt', count: 3, onRemove: vi.fn() }]} />,
    );
    expect(markup).toContain('id="deck-contents" hidden=""');
    expect(markup).not.toContain('Lightning Bolt');
  });

  it('makes a picker-enabled card row one accessible action instead of separate add/remove affordances', () => {
    const markup=renderToStaticMarkup(<DeckBuildContents id="contents" zone="atlas" entries={[
      {id:'site',name:'Vantage Hills',count:2,onPick:vi.fn(),onRemove:vi.fn(),onAdd:vi.fn()},
    ]}/>);
    expect(markup.match(/<button\b/g)).toHaveLength(1);
    expect(markup).toContain('aria-haspopup="dialog"');
    expect(markup).toContain('Options for Vantage Hills, 2 in Atlas');
    expect(markup).not.toContain('Remove one');
  });
});
