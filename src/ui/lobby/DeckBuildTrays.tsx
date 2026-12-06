import type { ReactNode } from 'react';
import './deckBuildTrays.css';

export type DeckBuildZone = 'avatar' | 'atlas' | 'spellbook' | 'collection';

export type DeckBuildEntry = {
  id: string;
  name: string;
  count: number;
  thumbnail?: ReactNode;
  /** Gallery builds use a single full-row action rather than inline edits. */
  onPick?: (anchor: HTMLButtonElement) => void;
  onAdd?: () => void;
  onRemove?: () => void;
};

const zones: readonly DeckBuildZone[] = ['avatar', 'atlas', 'spellbook', 'collection'];
const zoneNames: Record<DeckBuildZone, string> = {
  avatar: 'Avatar',
  atlas: 'Atlas',
  spellbook: 'Spellbook',
  collection: 'Collection',
};
const emptyZone: Record<DeckBuildZone, string> = {
  avatar: 'No Avatar chosen yet. Find one in the catalog.',
  atlas: 'No sites yet. Add sites from the catalog.',
  spellbook: 'The Spellbook is empty. Add non-site cards from the catalog.',
  collection: 'No collection cards yet. Add cards from the catalog.',
};

// The same button selects its deck section and provides the full hit area for
// a drag. The parent owns pointer tracking and deck validation for all inputs.
export function DeckBuildTargets({
  counts,
  selectedZone,
  eligibleZones,
  hoveredZone,
  onSelectZone,
  contentsId,
}: {
  counts: Record<DeckBuildZone, number>;
  selectedZone: DeckBuildZone | null;
  eligibleZones?: readonly DeckBuildZone[];
  hoveredZone?: DeckBuildZone | null;
  onSelectZone: (zone: DeckBuildZone) => void;
  contentsId: string;
}) {
  return (
    <div className="deck-trays__targets" role="group" aria-label="Deck sections and drop targets">
      {zones.map((zone) => {
        const eligible = eligibleZones?.includes(zone);
        const state = eligible === undefined ? undefined : eligible ? hoveredZone === zone ? 'over' : 'eligible' : 'unavailable';
        return (
          <button
            key={zone}
            type="button"
            className="lobby-btn deck-trays__target"
            data-deck-drop-zone={zone}
            data-drop-state={state}
            aria-pressed={selectedZone === zone}
            aria-controls={contentsId}
            onClick={() => onSelectZone(zone)}
          >
            <span>{zoneNames[zone]}</span>
            <span className="deck-trays__target-count">{counts[zone]}</span>
          </button>
        );
      })}
    </div>
  );
}

export function DeckBuildContents({
  zone,
  entries,
  id,
  description,
}: {
  zone: DeckBuildZone | null;
  entries: readonly DeckBuildEntry[];
  id: string;
  description?: string;
}) {
  return (
    <section className="deck-trays__contents" id={id} hidden={!zone} aria-labelledby={zone ? `${id}-heading` : undefined}>
      {zone && (
        <>
          <header className="deck-trays__contents-heading">
            <h3 id={`${id}-heading`}>{zoneNames[zone]}</h3>
            {description && <p className="lobby-muted">{description}</p>}
          </header>
          {entries.length ? (
            <ul key={zone} className="deck-trays__list" role="list" aria-label={`${zoneNames[zone]} cards`} tabIndex={0}>
              {entries.map((entry) => (
                <li key={entry.id} className={'deck-trays__entry'+(entry.onPick?' is-pickable':'')}>
                  {entry.thumbnail && <div className="deck-trays__thumbnail">{entry.thumbnail}</div>}
                  <div className="deck-trays__entry-copy">
                    <strong>{entry.name}</strong>
                    {entry.count > 1 && <span className="lobby-muted">{entry.count} copies</span>}
                  </div>
                  {entry.onPick ? <button type="button" className="deck-trays__entry-pick"
                    aria-haspopup="dialog" aria-label={`Options for ${entry.name}, ${entry.count} in ${zoneNames[zone]}`}
                    onClick={event=>entry.onPick?.(event.currentTarget)}/> : <div className="deck-trays__quantity">
                    {entry.onRemove&&<button
                      type="button"
                      className="lobby-btn is-subtle"
                      aria-label={`Remove one ${entry.name} from ${zoneNames[zone]}`}
                      onClick={entry.onRemove}
                    >
                      <span aria-hidden="true">−</span>
                    </button>}
                    {entry.onAdd && (
                      <button
                        type="button"
                        className="lobby-btn is-subtle"
                        aria-label={`Add one ${entry.name} to ${zoneNames[zone]}`}
                        onClick={entry.onAdd}
                      >
                        <span aria-hidden="true">+</span>
                      </button>
                    )}
                  </div>}
                </li>
              ))}
            </ul>
          ) : <p className="deck-trays__empty lobby-muted">{emptyZone[zone]}</p>}
        </>
      )}
    </section>
  );
}
