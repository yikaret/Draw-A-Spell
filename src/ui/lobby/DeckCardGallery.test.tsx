import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DeckCardGallery, DeckGalleryCard } from './DeckCardGallery';

const noop = () => {};

describe('DeckCardGallery', () => {
  it('shows search, set, sorting, filters and result count separately from card art', () => {
    const html = renderToStaticMarkup(<DeckCardGallery titleId="workshop-catalog"
      query="storm" onQueryChange={noop} setFilter="Gothic" onSetChange={noop} sets={['Alpha', 'Gothic']}
      sort="cost-desc" onSortChange={noop} count={24} total={92} quickFilters={<button>Water</button>}
      filters={<button>Ordinary</button>} activeFilterCount={2} onShowMore={noop}>
      <DeckGalleryCard cardName="Thunderstorm" isSite={false} onChoose={noop} art={<img src="/storm.webp" alt="" />} />
    </DeckCardGallery>);
    expect(html).toContain('aria-labelledby="workshop-catalog"');
    expect(html).toContain('aria-label="Search cards"');
    expect(html).toContain('<option value="Gothic" selected="">Gothic</option>');
    expect(html).toContain('<option value="cost-desc" selected="">Cost (high first)</option>');
    expect(html.match(/aria-expanded="false"/g)).toHaveLength(2);
    expect(html).toContain('Advanced Filters (2)');
    expect(html).toContain('24 / 92 cards');
    expect(html).toContain('aria-label="Thunderstorm"');
    expect(html).toContain('Show more cards');
  });

  it('marks Sites for rotated artwork, keeps exact copy counts, and gives touch drag a separate target', () => {
    const html = renderToStaticMarkup(<DeckGalleryCard cardName="Accursed Tower" isSite selected count={2}
      dragBind={{ onPointerDown: noop }} onChoose={noop} art={<img src="/tower.webp" alt="" />} />);
    expect(html).toContain('data-site="true"');
    expect(html).toContain('data-picked="true"');
    expect(html).toContain('aria-label="Accursed Tower, 2 in draft"');
    expect(html).toContain('>×2<');
    expect(html).toContain('aria-label="Place Accursed Tower in a tray"');
    expect(html.match(/aria-haspopup="dialog"/g)).toHaveLength(2);
  });

  it('keeps restricted cards inspectable from the picker but hides their drag grip', () => {
    const html = renderToStaticMarkup(<DeckGalleryCard cardName="Foot Soldier" isSite={false} unavailable="Token"
      dragBind={{ onPointerDown: noop }} onChoose={noop} art={<img src="/token.webp" alt="" />} />);
    expect(html).toContain('aria-label="Foot Soldier, Token"');
    expect(html).not.toContain('disabled');
    expect(html).not.toContain('in a tray');
  });

  it('shows a visible empty-state when no cards match', () => {
    const html = renderToStaticMarkup(<DeckCardGallery query="not a card" onQueryChange={noop} setFilter=""
      onSetChange={noop} sets={[]} sort="name-asc" onSortChange={noop} count={0} total={0} onShowMore={noop}>
      {null}
    </DeckCardGallery>);
    expect(html).toContain('No cards match these filters.');
    expect(html).not.toContain('Show more cards');
    expect(html).not.toContain('<ul');
  });
});
