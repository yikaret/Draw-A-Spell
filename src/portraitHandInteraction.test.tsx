import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MulliganOverlay, PersistentHandCard, startGameForTest, type Card } from './App';

const spell: Extract<Card, { kind: 'Spell' }> = {
  id: 'inspect-me', kind: 'Spell', name: 'Frostbolt', element: 'Air',
  cost: 2, threshold: { Air: 1, Water: 1 }, text: 'Deal 2 damage.',
};

describe('portrait hand and opening actions', () => {
  it.each([true, false])('keeps inspection available when playable=%s', (canPlay) => {
    const markup = renderToStaticMarkup(<PersistentHandCard
      card={spell} canPlay={canPlay} highlight={false} reducedMotion
      allowHorizontalPan playSfx={() => {}} onPlay={() => {}} onInspect={() => {}}
      isValidBoardDrop={() => false} onBoardDragEnd={() => {}} onDropToBoard={() => false}
    />);
    expect(markup).toContain(`data-playable="${canPlay}"`);
    expect(markup).toContain('aria-label="Inspect Frostbolt"');
    expect(markup).not.toContain('disabled=""');
    if (!canPlay) expect(markup).toContain('unavailable to play, tap to inspect');
    expect(markup).toContain('touch-action:pan-x');
  });

  it('gives the opening hand a separate scroller and persistent decision footer', () => {
    const avatar = (id: string): Extract<Card, { kind: 'Avatar' }> => ({
      id, kind: 'Avatar', name: 'Frost Mage', element: 'Air', power: 1, life: 20, code: 'FROST_MAGE',
    });
    const game = startGameForTest({
      avatars: { 1: { card: avatar('a1') }, 2: { card: avatar('a2') } },
      decks: { 1: { atlas: [], spellbook: [] }, 2: { atlas: [], spellbook: [] } },
    });
    game.handSpells[1] = [spell];
    (game as any)._pendingMulligan = { pid: 1, atlas: [], spells: [{ id: spell.id, mulligan: false }] };
    const markup = renderToStaticMarkup(<MulliganOverlay game={game} onChange={() => {}} />);
    expect(markup).toContain('so-mulligan-panel');
    expect(markup).toContain('Frost Mage — Opening Hand');
    const bodyEnd = markup.indexOf('so-mulligan-footer');
    expect(bodyEnd).toBeGreaterThan(markup.indexOf('so-mulligan-body'));
    expect(markup.indexOf('>Keep All</button>')).toBeGreaterThan(bodyEnd);
    expect(markup.indexOf('>Mulligan Selected</button>')).toBeGreaterThan(bodyEnd);
  });

  it('separates source selection from consistent card browsing controls', () => {
    const app = readFileSync(new URL('./App.tsx', import.meta.url), 'utf8');
    const hand = app.slice(app.indexOf('const scrollPortraitHand ='), app.indexOf('const portraitLogDrawer ='));
    expect(hand).toContain('selectPortraitHandSource(event.target.value)');
    expect(hand).toContain('aria-label="Show previous hand cards"');
    expect(hand).toContain('aria-label="Show next hand cards"');
    expect(hand).not.toContain('Use the arrow buttons to change hands');
    const browse = hand.slice(hand.indexOf('const browsePortraitHand ='), hand.indexOf('const selectPortraitHandSource ='));
    expect(browse).toContain('scrollPortraitHand(direction)');
    expect(browse).not.toContain('setPortraitHandZoneKey');
  });

  it('distinguishes choosing a hand card from choosing a board tile', () => {
    const app = readFileSync(new URL('./App.tsx', import.meta.url), 'utf8');
    expect(app).toContain('stateHasPendingBoardAction(game) && !portraitChoosingHandCard');
    expect(app).toContain('handRevealKey={portraitHandRevealRequest > 0 ? portraitHandRevealRequest : null}');
    expect(app).toContain('portraitHandRequestSeenRef.current !== requestKey');
    expect(app).toContain('setPortraitHandZoneKey(\'main\')');
  });
});
