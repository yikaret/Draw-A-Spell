import { useId, useState, type ReactEventHandler } from 'react';
import { LobbyDialog } from './LobbyShell';
import './deckShowcase.css';

export type DeckShowcase = { name: string; image?: string };
export type ShowcaseCandidate = DeckShowcase & { kind: string; setName?: string };
type ArtDelivery = {
  artSources: (image?: string) => readonly string[];
  onArtError: ReactEventHandler<HTMLImageElement>;
};

const artKey = (card: DeckShowcase) => JSON.stringify([card.name, card.image || '']);
export const sameShowcase = (a?: DeckShowcase | null, b?: DeckShowcase | null): boolean =>
  a && b ? artKey(a) === artKey(b) : !a && !b;

// Multiple copies of a card share an artwork choice. Different printings still
// get separate tiles when the draft contains separate image sources.
export function deckShowcaseOptions(cards: readonly ShowcaseCandidate[], avatar?: DeckShowcase | null): ShowcaseCandidate[] {
  const unique = new Map<string, ShowcaseCandidate>();
  for (const card of cards) {
    if (!card.image || sameShowcase(card, avatar)) continue;
    const key = artKey(card);
    if (!unique.has(key)) unique.set(key, card);
  }
  return [...unique.values()].sort((a, b) => a.name.localeCompare(b.name) || (a.setName ?? '').localeCompare(b.setName ?? ''));
}

function ShowcaseArt({ card, landscape, artSources, onArtError }: ArtDelivery & { card?: DeckShowcase | null; landscape?: boolean }) {
  const [src, ...fallbacks] = artSources(card?.image);
  return (
    <span className={`deck-showcase__art${landscape ? ' is-landscape' : ''}`} aria-hidden="true">
      <span>✦</span>
      {src && <img key={src} src={src} data-fallbacks={fallbacks.join('|')} alt="" loading="lazy" decoding="async"
        onError={onArtError} onLoad={({ currentTarget: image }) => {
          // Some Site print files are portrait images stored on their side.
          image.toggleAttribute('data-sideways', Boolean(landscape && image.naturalHeight > image.naturalWidth));
        }} />}
    </span>
  );
}

export function DeckShowcaseControl({ current, landscape, followsAvatar, enabled, dialogId, open, onOpen, ...delivery }: ArtDelivery & {
  current: DeckShowcase | null;
  landscape?: boolean;
  followsAvatar: boolean;
  enabled: boolean;
  dialogId: string;
  open: boolean;
  onOpen: () => void;
}) {
  return (
    <button type="button" className="lobby-btn deck-showcase" aria-haspopup="dialog" aria-controls={open ? dialogId : undefined}
      aria-expanded={open} onClick={onOpen} disabled={!enabled}>
      <ShowcaseArt card={current} landscape={landscape} {...delivery} />
      <span className="deck-showcase__copy">
        <span className="deck-showcase__eyebrow">Deck showcase</span>
        <strong>{current?.name ?? 'Choose a cover card'}</strong>
        <small>{!enabled ? 'Add a card with artwork to get started.' : followsAvatar && current ? 'Uses your Avatar by default' : 'Shown with your deck in the library and match setup'}</small>
      </span>
      {enabled && <span className="deck-showcase__action">{current ? 'Change artwork' : 'Choose artwork'} <span aria-hidden="true">›</span></span>}
    </button>
  );
}

const kindLabels: Record<string, string> = { Unit: 'Minion', Spell: 'Magic', ArtifactCard: 'Artifact', AuraCard: 'Aura' };

export function DeckShowcasePicker({ id, avatar, override, options, onClose, onApply, ...delivery }: ArtDelivery & {
  id: string;
  avatar: DeckShowcase | null;
  override: DeckShowcase | null;
  options: readonly ShowcaseCandidate[];
  onClose: () => void;
  onApply: (choice: DeckShowcase | null) => void;
}) {
  const [query, setQuery] = useState('');
  const [choice, setChoice] = useState(override);
  const statusId = useId();
  const term = query.trim().toLowerCase();
  const visible = options.filter((card) => `${card.name} ${kindLabels[card.kind] ?? card.kind} ${card.setName ?? ''}`.toLowerCase().includes(term));
  const tile = (card: DeckShowcase | null, label: string, caption: string, value: DeckShowcase | null, landscape = false) => {
    const selected = sameShowcase(value, choice);
    return (
      <button key={value ? artKey(value) : 'default'} type="button" className="lobby-btn deck-showcase-picker__tile"
        aria-pressed={selected} onClick={() => setChoice(value)}>
        <ShowcaseArt card={card} landscape={landscape} {...delivery} />
        <span className="deck-showcase-picker__caption"><strong>{label}</strong><small>{caption}</small></span>
        {selected && <span className="deck-showcase-picker__badge" aria-hidden="true">✓ Selected</span>}
      </button>
    );
  };

  return (
    <LobbyDialog id={id} title="Choose showcase artwork" className="deck-showcase-picker" onClose={onClose}>
      <p className="lobby-muted">Pick a cover from the cards in this draft. This won’t change your deck list.</p>
      <label className="lobby-field">Find artwork
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by card name, type, or set" />
      </label>
      <div className="deck-showcase-picker__results" aria-label="Showcase artwork choices" role="group">
        {!term && tile(avatar, avatar ? 'Use Avatar artwork' : 'No showcase artwork', avatar?.name ?? 'Use the default deck cover', null)}
        {visible.map((card) => tile(card, card.name, [kindLabels[card.kind] ?? card.kind, card.setName].filter(Boolean).join(' · '), { name: card.name, image: card.image }, card.kind === 'Site'))}
        {term && !visible.length && <p className="lobby-empty">No artwork matches your search.</p>}
      </div>
      <div className="deck-showcase-picker__footer">
        <small id={statusId} aria-live="polite">Selected: {choice?.name ?? (avatar ? `${avatar.name} (Avatar)` : 'Default deck cover')}</small>
        <div className="lobby-dialog-actions">
          <button type="button" className="lobby-btn is-subtle" onClick={onClose}>Cancel</button>
          <button type="button" className="lobby-btn is-primary" aria-describedby={statusId} onClick={() => onApply(choice)}>Use this artwork</button>
        </div>
      </div>
    </LobbyDialog>
  );
}
