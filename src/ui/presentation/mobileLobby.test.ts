import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { LobbyShell } from '../lobby/LobbyShell';

const app = readFileSync(fileURLToPath(new URL('../../App.tsx', import.meta.url)), 'utf8');
const css = readFileSync(fileURLToPath(new URL('../lobby/deckWorkshop.css', import.meta.url)), 'utf8');
const gallery = readFileSync(fileURLToPath(new URL('../lobby/deckCardGallery.css', import.meta.url)), 'utf8');
const localLobby = app.slice(app.indexOf('const localLobbyDashboard = ('), app.indexOf('const onlineRoomPanel ='));
const workshop = app.slice(app.indexOf('function DeckBuilder('));

describe('shared lobby and deck workshop hierarchy', () => {
  it('shares the same navigation and exposes the selected play location', () => {
    const show = (mode: 'local' | 'online') => renderToStaticMarkup(createElement(LobbyShell, {
      mode,
      title: 'Play',
      description: 'Set up a match.',
      logo: '/assets/DrawAS_Clear.png',
      profile: 'Guest',
      onProfile: () => {},
      onMode: () => {},
      onDecks: () => {},
      onLearn: () => {},
      children: 'Lobby content',
    }));
    const local = show('local');
    const online = show('online');
    expect(local).toContain('aria-label="Main navigation"');
    expect(online).toContain('aria-label="Main navigation"');
    expect(local).toContain('aria-pressed="true">Local play');
    expect(local).toContain('aria-pressed="false">Online lobby');
    expect(online).toContain('aria-pressed="false">Local play');
    expect(online).toContain('aria-pressed="true">Online lobby');
    expect(app.includes('<LobbyShell'), 'App renders the shared lobby shell').toBe(true);
  });

  it('provides one local start action using the existing readiness and launch flow', () => {
    expect(localLobby.match(/className="lobby-footer"/g)).toHaveLength(1);
    const primary = localLobby.slice(localLobby.indexOf('className="lobby-footer"'));
    expect(primary).toContain('disabled={!canStart}');
    expect(primary).toContain('void handleStart()');
  });

  it('retains secondary table settings inside a native disclosure', () => {
    expect(localLobby).toContain('<details className="lobby-config"');
    expect(localLobby).toContain('<summary>Table options');
    expect(localLobby).toContain('setHotSeatLayout');
    expect(localLobby).toContain('setP1Type');
    expect(localLobby).toContain('setP2Type');
    expect(localLobby).toContain('setCpuProfileId');
  });

  it('keeps the room panel hidden while browsing without a session', () => {
    expect(app.includes('const onlineRoomPanel = onlineSessionForRole ? ('), 'online room requires a session').toBe(true);
    expect(app.includes('currentRoom={onlineRoomPanel}'), 'OnlineLobby receives the contextual room panel').toBe(true);
  });

  it('opens the gallery first and routes drops and picker confirms through the same draft action', () => {
    expect(workshop).toContain("useState<'shelves' | 'build'>('build')");
    expect(workshop).toContain('applyDeckCardAction({atlas,spellbook:spells,collection,avatar:avatarCard},action,newCardInstance,deckCardRestriction)');
    expect(workshop).toContain("commitDeckCard({mode:'add',card,quantity:1,destination:zone})");
    expect(workshop).toContain('onConfirm={commitDeckCard}');
    expect(workshop).toContain('openCatalogPick(card,event.currentTarget)');
    expect(workshop).toContain("source:selectedZone,sourceCopies:count");
    expect(workshop).toContain('<summary>More deck actions</summary>');
    expect(workshop).toContain("onClick={() => void saveToPlayerShelf()}>{savedDeck ? 'Save changes' : 'Save to library'}");
    expect(workshop).toContain('onClick={() => void saveToPlayerShelf(true)}>Save as copy');
    expect(workshop).toMatch(/if \(savedDeck && !asCopy\) \{\s*saveEntry\(savedDeck\.id, savedDeck\.name\);\s*return;/);
    expect(workshop).toContain('onClick={importDeckFromUrl}');
  });

  it('keeps the trays sticky while card art can scroll and the touch grip can drag', () => {
    expect(css).toContain('@media (max-width: 760px)');
    expect(css).toContain('position: sticky');
    expect(gallery).toContain('grid-template-columns: repeat(4, minmax(0, 1fr))');
    expect(gallery).toMatch(/\.so-deck-gallery__cards\s*\{\s*grid-template-columns: minmax\(0, 1fr\)/);
    expect(gallery).toContain('aspect-ratio: 63 / 88');
    expect(gallery).toMatch(/\.so-deck-gallery-card__art\s*{[^}]*touch-action: pan-y/);
    expect(gallery).toMatch(/\.so-deck-gallery-card__grip\s*{[^}]*touch-action: none/);
  });
});
