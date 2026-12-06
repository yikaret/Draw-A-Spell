import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DeckLibrary } from './DeckLibrary';
import { LobbyShell } from './LobbyShell';

const noop = () => {};

describe('themed deck library', () => {
  it('marks Decks as the current page and keeps the same primary navigation', () => {
    const page = renderToStaticMarkup(<LobbyShell
      mode="local" page="decks" title="Decks" description="Build your deck." logo="/logo.png" profile="Guest"
      onMode={noop} onDecks={noop} onPlay={noop} onLearn={noop} onProfile={noop}
    >Deck controls</LobbyShell>);
    expect(page).toContain('aria-label="Main navigation"');
    expect(page).toContain('aria-current="page">Decks');
    expect(page).toContain('>Play</button>');
    expect(page).not.toContain('aria-label="Play location"');
  });

  it('shows deck counts and keeps open and delete as separate actions', () => {
    const page = renderToStaticMarkup(<DeckLibrary title="Saved decks" action="Open" onArtError={noop}
      entries={[{
        id: 'one', name: 'Island Path', detail: '16 Atlas · 36 Spellbook', onSelect: noop, onDelete: noop,
        art: { sources: ['/first.png', '/fallback.png'] },
      }]} />);
    expect(page).toContain('16 Atlas · 36 Spellbook');
    expect(page).toContain('data-fallbacks="/fallback.png"');
    expect(page).toContain('Open</span></button><button');
    expect(page).toContain('aria-label="Delete Island Path"');
  });

  it('communicates a selected deck without relying on its artwork or color', () => {
    const page = renderToStaticMarkup(<DeckLibrary title="Starter decks" action="Choose" onArtError={noop}
      entries={[{ id: 'one', name: 'Flamecaller', selected: true, onSelect: noop }]} />);
    expect(page).toContain('aria-current="true"');
    expect(page).toContain('>Selected</span>');
    expect(page).toContain('Flamecaller');
  });
});
