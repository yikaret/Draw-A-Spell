import {
  useId,
  useState,
  type ButtonHTMLAttributes,
  type MouseEvent,
  type ReactNode,
} from 'react';
import './deckCardGallery.css';

export type DeckGallerySort = 'name-asc' | 'name-desc' | 'cost-asc' | 'cost-desc';
type IconName = 'search' | 'sets' | 'sort' | 'drag';

function GalleryIcon({ name }: { name: IconName }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" width="17" height="17" fill="none"
      stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      {name === 'search' && <><circle cx="8.5" cy="8.5" r="5" /><path d="m12.1 12.1 4.4 4.4" /></>}
      {name === 'sets' && <path d="m2.5 6 7.5-3.5L17.5 6 10 9.5 2.5 6Zm0 4 7.5 3.5 7.5-3.5m-15 4 7.5 3.5 7.5-3.5" />}
      {name === 'sort' && <path d="M6 16V4M2.5 7.5 6 4l3.5 3.5M14 4v12m-3.5-3.5L14 16l3.5-3.5" />}
      {name === 'drag' && <path d="M10 2.5v15m0-15-2.5 2.5M10 2.5l2.5 2.5m-5 10L10 17.5l2.5-2.5M2.5 10h15m-15 0L5 7.5M2.5 10 5 12.5m10-5 2.5 2.5-2.5 2.5" />}
    </svg>
  );
}

export function DeckCardGallery({
  titleId, query, onQueryChange, setFilter, onSetChange, sets, sort, onSortChange,
  quickFilters, filters, activeFilterCount, backdropSrc, count, total, onShowMore, children,
}: {
  titleId?: string;
  query: string;
  onQueryChange: (text: string) => void;
  setFilter: string;
  onSetChange: (set: string) => void;
  sets: readonly string[];
  sort: DeckGallerySort;
  onSortChange: (sort: DeckGallerySort) => void;
  backdropSrc?: string;
  quickFilters?: ReactNode;
  filters?: ReactNode;
  activeFilterCount?: number;
  count: number;
  total: number;
  onShowMore: () => void;
  children: ReactNode;
}) {
  const instanceTitle = useId();
  const heading = titleId ?? instanceTitle;
  const [openFilter, setOpenFilter] = useState<'quick' | 'advanced' | null>(null);
  const filterId = `${instanceTitle}-filters`;
  return (
    <section className="deck-workshop__browser so-deck-gallery" aria-labelledby={heading}>
      {backdropSrc && <img className="so-deck-gallery__backdrop" src={backdropSrc} alt="" aria-hidden="true" draggable={false} />}
      <header className="so-deck-gallery__header">
        <h2 id={heading}>Card Library</h2>
        <p>Tap a card to choose copies and a destination.</p>
      </header>
      <div className="so-deck-gallery__fields">
        <label className="so-deck-gallery__field so-deck-gallery__search">
          <GalleryIcon name="search" />
          <input type="search" placeholder="Search cards…" aria-label="Search cards" value={query}
            onChange={event => onQueryChange(event.target.value)} />
        </label>
        <label className="so-deck-gallery__field so-deck-gallery__sets">
          <GalleryIcon name="sets" />
          <select aria-label="Card set" value={setFilter} onChange={event => onSetChange(event.target.value)}>
            <option value="">All sets</option>
            {sets.map(set => <option key={set} value={set}>{set}</option>)}
          </select>
        </label>
        <label className="so-deck-gallery__field so-deck-gallery__sort">
          <GalleryIcon name="sort" />
          <select aria-label="Card sort order" value={sort} onChange={event => onSortChange(event.target.value as DeckGallerySort)}>
            <option value="name-asc">Name (A–Z)</option>
            <option value="name-desc">Name (Z–A)</option>
            <option value="cost-asc">Cost (low first)</option>
            <option value="cost-desc">Cost (high first)</option>
          </select>
        </label>
      </div>
      <div className="so-deck-gallery__filterbar">
        {quickFilters != null && <button type="button" className="so-deck-gallery__filter"
          aria-expanded={openFilter === 'quick'} aria-controls={filterId}
          onClick={() => setOpenFilter(openFilter === 'quick' ? null : 'quick')}>Quick Filters</button>}
        {filters != null && <button type="button" className="so-deck-gallery__filter"
          aria-expanded={openFilter === 'advanced'} aria-controls={filterId}
          onClick={() => setOpenFilter(openFilter === 'advanced' ? null : 'advanced')}>
          Advanced Filters{activeFilterCount ? ` (${activeFilterCount})` : ''}
        </button>}
        <p aria-live="polite" className="so-deck-gallery__stat">
          {total ? <>{count.toLocaleString()} / {total.toLocaleString()} cards</> : 'No cards match these filters.'}
        </p>
      </div>
      <div id={filterId} className="so-deck-gallery__filter-content" hidden={!openFilter}>
        {openFilter === 'quick' ? quickFilters : openFilter === 'advanced' ? filters : null}
      </div>
      {total > 0 && <ul className="so-deck-gallery__cards" aria-label="Card catalog" role="list">{children}</ul>}
      {count < total && <button type="button" className="so-deck-gallery__more" onClick={onShowMore}>Show more cards</button>}
    </section>
  );
}

type PointerBindings = Pick<ButtonHTMLAttributes<HTMLButtonElement>,
  'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onPointerCancel' | 'onLostPointerCapture' | 'onDragStart'>;

/** Sorcery's catalog already scans Sites sideways in a portrait image.
 * Only the game's landscape missing-art face needs that same orientation. */
export function DeckGalleryCard({
  cardName, isSite, selected, unavailable, count, bind, dragBind, onChoose, art, variantAction,
}: {
  cardName: string;
  isSite: boolean;
  selected?: boolean;
  unavailable?: string;
  count?: number;
  bind?: PointerBindings;
  dragBind?: PointerBindings;
  onChoose: (event: MouseEvent<HTMLButtonElement>) => void;
  art: ReactNode;
  variantAction?: ReactNode;
}) {
  const countNote = count ? `, ${count} in draft` : '';
  return (
    <li className="so-deck-gallery-card" data-picked={selected || undefined}>
      <button type="button" className="so-deck-gallery-card__art" data-site={isSite || undefined}
        aria-haspopup="dialog" aria-label={`${cardName}${unavailable ? `, ${unavailable}` : ''}${countNote}`}
        title={cardName} {...(!unavailable && bind)} onClick={onChoose}>
        <span className="so-deck-gallery-card__face" aria-hidden="true">{art}</span>
        {(!!count || unavailable) && <span className="so-deck-gallery-card__badges" aria-hidden="true">
          {unavailable && <span className="so-deck-gallery-card__badge is-restricted">{unavailable}</span>}
          {!!count && <span className="so-deck-gallery-card__badge">×{count}</span>}
        </span>}
      </button>
      {!unavailable && dragBind && <button type="button" className="so-deck-gallery-card__grip"
        aria-label={`Place ${cardName} in a tray`} aria-haspopup="dialog"
        title={`Drag ${cardName} to a tray`} {...dragBind} onClick={onChoose}>
        <span><GalleryIcon name="drag" /></span>
      </button>}
      {variantAction && <div className="so-deck-gallery-card__variant">{variantAction}</div>}
    </li>
  );
}
