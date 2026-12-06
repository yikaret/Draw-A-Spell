import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { inspectorArtPresentation } from '../ui/presentation/CardInspectorBottomSheet';
import { advanceImageSource, orderedImageSources } from '../ui/presentation/artworkImageFallbacks';
import styles from './ReleasedCardLibrary.module.css';

export type ReleasedCardEntry = {
  definition: {
    name: string;
    type: string;
    rulesText?: string | null;
    imagePath?: string | null;
    cost?: number | null;
    attack?: number | null;
    defence?: number | null;
    life?: number | null;
    thresholds?: Record<string, number | undefined> | null;
    elements?: string | null;
    subTypes?: string | readonly string[] | null;
    rarity?: string | null;
    setName?: string | null;
  };
  automation: 'ready' | 'reference-only';
  note?: string;
};

export type ReleasedCardFilter = 'all' | ReleasedCardEntry['automation'];

export function filterReleasedCards(entries: readonly ReleasedCardEntry[], query: string, filter: ReleasedCardFilter): ReleasedCardEntry[] {
  const text = query.trim().toLowerCase();
  return entries.filter(entry => (filter === 'all' || entry.automation === filter) &&
    (!text || `${entry.definition.name} ${entry.definition.rulesText ?? ''} ${entry.definition.type} ${entry.definition.elements ?? ''}`.toLowerCase().includes(text)))
    .sort((a, b) => a.definition.name.localeCompare(b.definition.name, 'en'));
}

export const releasedCardArtPresentation = (type: string, naturalSize?: { width: number; height: number } | null) =>
  inspectorArtPresentation(type, undefined, naturalSize);

type Props = {
  entries: readonly ReleasedCardEntry[];
  resolveAssetSrc?: (src: string) => string | undefined;
  resolveAssetFallbacks?: (src: string) => string[];
  onClose?: () => void;
};

function CardArt({ entry, resolveAssetSrc, resolveAssetFallbacks }: { entry: ReleasedCardEntry } & Pick<Props, 'resolveAssetSrc' | 'resolveAssetFallbacks'>) {
  const [naturalSize, setNaturalSize] = useState<{ width: number; height: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const source = entry.definition.imagePath;
  const sources = source ? orderedImageSources(resolveAssetSrc?.(source) ?? source, resolveAssetFallbacks?.(source)) : [];
  const sourceKey = sources.join('|');
  useEffect(() => { setFailed(false); setNaturalSize(null); }, [sourceKey]);
  const art = releasedCardArtPresentation(entry.definition.type, naturalSize);
  return <div className={styles.art} style={{ '--card-art-ratio': art.aspectRatio } as React.CSSProperties}
    data-card-art-layout={art.landscape ? 'landscape' : 'portrait'} data-card-art-rotation={art.rotate90 ? '90' : '0'}>
    {!sources.length || failed ? <div className={styles.artUnavailable}>Artwork unavailable<br /><strong>{entry.definition.name}</strong></div> : <img
      key={sources[0]} src={sources[0]} data-fallbacks={sources.slice(1).join('|')} alt={`${entry.definition.name} card`}
      data-rotate={art.rotate90 ? '90' : '0'} loading="lazy" decoding="async" draggable={false}
      onLoad={event => setNaturalSize({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })}
      onError={event => { if (!advanceImageSource(event.currentTarget)) setFailed(true); }} />}
  </div>;
}

function RulesFacts({ entry }: { entry: ReleasedCardEntry }) {
  const definition = entry.definition;
  const site = /^Site$/i.test(definition.type);
  const threshold = Object.entries(definition.thresholds ?? {}).filter(([, value]) => (value ?? 0) > 0)
    .map(([element, value]) => `${element.charAt(0).toUpperCase()}${element.slice(1)} ${value}`).join(' · ') || 'None';
  return <dl className={styles.facts}>
    {!site && <div><dt>Cost</dt><dd>{definition.cost ?? '—'}</dd></div>}
    <div><dt>{site ? 'Provides' : 'Threshold'}</dt><dd>{threshold}</dd></div>
    {definition.attack != null && <div><dt>Power</dt><dd>{definition.attack}</dd></div>}
    {definition.life != null && <div><dt>Life</dt><dd>{definition.life}</dd></div>}
  </dl>;
}

export function ReleasedCardLibrary({ entries, resolveAssetSrc, resolveAssetFallbacks, onClose }: Props) {
  const id = useId();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<ReleasedCardFilter>('all');
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const detailsRef = useRef<HTMLElement>(null);
  const closeCardRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLButtonElement | null>(null);
  const visible = useMemo(() => filterReleasedCards(entries, query, filter), [entries, query, filter]);
  const selected = entries.find(entry => entry.definition.name === selectedName);
  const readyCount = entries.filter(entry => entry.automation === 'ready').length;
  const referenceCount = entries.length - readyCount;
  const closeCard = () => { setSelectedName(null); openerRef.current?.focus({ preventScroll: true }); };
  useEffect(() => {
    if (!selected) return;
    detailsRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'auto' });
    closeCardRef.current?.focus({ preventScroll: true });
  }, [selectedName]);

  return <section className={styles.library} aria-label="Released card library" onKeyDown={event => {
    if (event.key === 'Escape' && selected) { event.preventDefault(); event.stopPropagation(); closeCard(); }
  }}>
    <header className={styles.header}><div><span className={styles.kicker}>The latest release</span><h2>Card Library</h2></div>
      {onClose && <button type="button" className={styles.close} aria-label="Close card library" onClick={onClose}>×</button>}
    </header>
    <p className={styles.intro}>{entries.length} released cards · {readyCount} ready · {referenceCount} reference only</p>
    <p className={styles.notice}>Browse the complete release here. Reference-only cards can be inspected, but are not selectable for playable decks. This library does not add or play cards.</p>
    <label className={styles.search} htmlFor={id + '-search'}>Search cards
      <input id={id + '-search'} type="search" autoComplete="off" placeholder="Name, rules text, type or element" value={query} onChange={event => setQuery(event.target.value)} />
    </label>
    <div className={styles.filters} role="group" aria-label="Card automation status">
      {([['all', `All (${entries.length})`], ['ready', `Ready (${readyCount})`], ['reference-only', `Reference only (${referenceCount})`]] as const).map(([value, label]) =>
        <button type="button" key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>)}
    </div>
    {selected && <section ref={detailsRef} className={styles.details} aria-label={`${selected.definition.name} details`}>
      <header><div><h3>{selected.definition.name}</h3><p>{selected.definition.type}{selected.definition.rarity ? ` · ${selected.definition.rarity}` : ''}</p></div>
        <button ref={closeCardRef} type="button" onClick={closeCard} aria-label="Close card details">×</button></header>
      <div className={styles.detailGrid} data-site={/^Site$/i.test(selected.definition.type)}>
        <CardArt entry={selected} resolveAssetSrc={resolveAssetSrc} resolveAssetFallbacks={resolveAssetFallbacks} />
        <div><span className={styles.status} data-ready={selected.automation === 'ready'}>{selected.automation === 'ready' ? 'Ready to play' : 'Reference only'}</span>
          <RulesFacts entry={selected} />
          <p className={styles.rules}>{selected.definition.rulesText?.trim() || 'No rules text is available.'}</p>
          {selected.automation === 'reference-only' && <p className={styles.reference}>Rules reference only. This card cannot be selected for a playable deck yet.</p>}
          {selected.note && <p className={styles.note}>{selected.note}</p>}
        </div>
      </div>
    </section>}
    <p className={styles.resultCount} role="status" aria-live="polite">Showing {visible.length} of {entries.length} cards</p>
    {visible.length === 0 ? <p className={styles.empty}>No cards match. Try another name or show all cards.</p> : <div className={styles.grid}>
      {visible.map(entry => <article className={styles.card} key={entry.definition.name}>
        <h3>{entry.definition.name}</h3>
        <span className={styles.status} data-ready={entry.automation === 'ready'}>{entry.automation === 'ready' ? 'Ready to play' : 'Reference only'}</span>
        <button type="button" className={styles.inspect} aria-label={`Inspect ${entry.definition.name}`} aria-expanded={selectedName === entry.definition.name}
          onClick={event => { openerRef.current = event.currentTarget; setSelectedName(entry.definition.name); }}>
          <CardArt entry={entry} resolveAssetSrc={resolveAssetSrc} resolveAssetFallbacks={resolveAssetFallbacks} />
          <span>View card details ↗</span>
        </button>
        <p className={styles.kind}>{entry.definition.type}</p>
      </article>)}
    </div>}
  </section>;
}
