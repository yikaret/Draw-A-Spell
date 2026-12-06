import { useId } from 'react';
import './deckLibrary.css';

type LibraryArt = { sources: readonly string[] };
export type DeckLibraryEntry = {
  id: string;
  name: string;
  detail?: string;
  art?: LibraryArt;
  selected?: boolean;
  onSelect: () => void;
  onDelete?: () => void;
};

// Shared rows keep browsing decks and choosing a match deck visually consistent.
export function DeckLibrary({
  title,
  description,
  emptyText,
  entries,
  action,
  onArtError,
}: {
  title: string;
  description?: string;
  emptyText?: string;
  entries: readonly DeckLibraryEntry[];
  action: 'Open' | 'Choose';
  onArtError: React.ReactEventHandler<HTMLImageElement>;
}) {
  const headingId = useId();
  return (
    <section className="deck-library lobby-section" aria-labelledby={headingId}>
      <header className="deck-library__header">
        <h2 id={headingId}>{title} <span className="lobby-count">{entries.length}</span></h2>
        {description && <p className="lobby-muted">{description}</p>}
      </header>
      {entries.length === 0 ? <p className="lobby-empty">{emptyText}</p> : (
        <ul className="deck-library__list">
          {entries.map(({ id, name, detail, art, selected, onSelect, onDelete }) => (
            <li className="deck-library__row" key={id}>
              <button
                type="button"
                className="lobby-btn deck-library__deck"
                aria-current={selected ? 'true' : undefined}
                onClick={onSelect}
              >
                <span className="deck-library__art" aria-hidden="true">
                  {art?.sources[0] ? (
                    <img src={art.sources[0]} data-fallbacks={art.sources.slice(1).join('|')}
                      alt="" loading="lazy" decoding="async" onError={onArtError} />
                  ) : <span>✦</span>}
                </span>
                <span className="deck-library__copy">
                  <strong>{name}</strong>
                  {detail && <small>{detail}</small>}
                </span>
                <span className="deck-library__action">{selected ? 'Selected' : action}</span>
              </button>
              {onDelete && (
                <button type="button" className="lobby-btn is-subtle deck-library__delete"
                  aria-label={`Delete ${name}`} onClick={onDelete}>
                  Delete
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
