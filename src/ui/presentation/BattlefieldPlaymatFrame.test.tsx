import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { BattlefieldPlaymatFrame } from './BattlefieldPlaymatFrame'

describe('BattlefieldPlaymatFrame', () => {
  it('offers a non-draw peek beside the pile or in the active draw prompt, not on an empty deck', () => {
    const p1 = { player: 1 as const, atlasCount: 4, spellbookCount: 3, cemeteryCount: 0, banishedCount: 0,
      canDrawAtlas: true, canDrawSpellbook: true, onDrawAtlas: () => {}, onDrawSpellbook: () => {},
      onLookAtSpellbookTop: () => {} };
    const p2 = { player: 2 as const, atlasCount: 4, spellbookCount: 3, cemeteryCount: 0, banishedCount: 0 };
    const render = (first = p1, turn: 1 | 2 | null = null) => renderToStaticMarkup(<BattlefieldPlaymatFrame
      playerOne={first} playerTwo={p2} activeDrawPlayer={turn} turnStartPlayer={turn}><div>Board</div></BattlefieldPlaymatFrame>);
    expect(render()).toContain('data-look-ready="true"');
    expect(render()).not.toContain('Draw from Spellbook');
    expect(render(p1, 1)).toContain('Draw from Spellbook');
    expect(render(p1, 1)).toContain('Look at top card of your Spellbook');
    expect(render(p1, 1)).not.toContain('data-look-ready="true"');
    expect(render({ ...p1, spellbookCount: 0 })).not.toContain('Look at top card of your Spellbook');
  });
  it('uses compact buttons for populated quest piles and omits an empty rail', () => {
    const empty = { atlasCount: 0, spellbookCount: 0, cemeteryCount: 0, banishedCount: 0 }
    const markup = renderToStaticMarkup(
      <BattlefieldPlaymatFrame
        compactQuestPiles
        playerOne={{ ...empty, player: 1, cemeteryCount: 2, onOpenCemetery: () => {} }}
        playerTwo={{ ...empty, player: 2 }}
      >
        <div>Battlefield</div>
      </BattlefieldPlaymatFrame>,
    )

    expect(markup).toContain('aria-label="Your card piles"')
    expect(markup).toContain('Open Player 1 cemetery, 2 cards')
    expect(markup).not.toContain('Enemy card piles')
    expect(markup.match(/<button type="button" class="so-playmat-zone/g)).toHaveLength(1)
    expect(markup).not.toContain('so-playmat-zone__well')
  })

  it('maps both players zones and activates only the current draw piles', () => {
    const markup = renderToStaticMarkup(
      <BattlefieldPlaymatFrame
        activeDrawPlayer={1}
        turnNumber={7}
        resolveAssetSrc={(src) => `https://assets.example${src}`}
        playerOne={{
          player: 1,
          displayName: 'Flamecaller',
          atlasCount: 18,
          spellbookCount: 31,
          cemeteryCount: 4,
          banishedCount: 3,
          canDrawAtlas: true,
          canDrawSpellbook: true,
          onDrawAtlas: () => {},
          onDrawSpellbook: () => {},
          onOpenCemetery: () => {},
          onOpenBanished: () => {},
        }}
        playerTwo={{
          player: 2,
          atlasCount: 20,
          spellbookCount: 28,
          cemeteryCount: 2,
          banishedCount: 1,
          canDrawAtlas: false,
          canDrawSpellbook: false,
          onOpenCemetery: () => {},
          onOpenBanished: () => {},
        }}
      >
        <div>Battlefield</div>
      </BattlefieldPlaymatFrame>,
    )

    expect(markup).toContain('slot-far-left')
    expect(markup).toContain('slot-inner-right')
    expect(markup).toContain('slot-far-right')
    expect(markup.match(/data-zone-side="left"/g)).toHaveLength(2)
    expect(markup.match(/data-zone-side="right"/g)).toHaveLength(2)
    expect(markup).toContain('Open Player 1 cemetery, 4 cards')
    expect(markup).toContain('Open Player 2 cemetery, 2 cards')
    expect(markup).toContain('Open Player 1 banished, 3 cards')
    expect(markup).toContain('Open Player 2 banished, 1 card')
    expect(markup.match(/<button type="button" class="so-playmat-zone/g)).toHaveLength(8)
    expect(markup.match(/https:\/\/assets\.example\/assets\/Sorcery_Atlas\.png/g)).toHaveLength(3)
    expect(markup.match(/https:\/\/assets\.example\/assets\/Sorcery_Spellbook\.png/g)).toHaveLength(3)
    expect(markup.match(/data-draw-ready="true"/g)).toHaveLength(2)
    expect(markup).toContain('Draw phase · choose a deck')
    expect(markup).toContain('Flamecaller begins their turn, choose a deck to draw from')
    expect(markup).toContain('Turn 7 · Flamecaller')
    expect(markup).toContain('Your Turn Begins')
    expect(markup).toContain('Flamecaller')
    expect(markup).toContain('Draw a Site')
    expect(markup).toContain('Draw a Spell')
    expect(markup).toContain('Inspect Board First')
    expect(markup).not.toContain('title=')
  })

  it('shows a non-interactive turn indicator while the other player chooses', () => {
    const markup = renderToStaticMarkup(
      <BattlefieldPlaymatFrame
        turnStartPlayer={2}
        turnNumber={4}
        playerOne={{
          player: 1,
          atlasCount: 18,
          spellbookCount: 31,
          cemeteryCount: 0,
          banishedCount: 0,
        }}
        playerTwo={{
          player: 2,
          displayName: 'Geomancer',
          atlasCount: 16,
          spellbookCount: 26,
          cemeteryCount: 1,
          banishedCount: 0,
        }}
      >
        <div>Battlefield</div>
      </BattlefieldPlaymatFrame>,
    )

    expect(markup).toContain('data-start-phase="true"')
    expect(markup).toContain('Enemy turn begins. Geomancer is taking their turn.')
    expect(markup).toContain('Enemy Turn Begins')
    expect(markup).toContain('Geomancer is taking their turn.')
    expect(markup).toContain('Geomancer')
    expect(markup).not.toContain('Your Turn Begins')
    expect(markup).not.toContain('so-turn-opening__choices')
    expect(markup).not.toContain('so-turn-opening__mini-stack')
  })

  it('faces Player 2 draw choices toward the opposite table edge in hotseat mode', () => {
    const markup = renderToStaticMarkup(
      <BattlefieldPlaymatFrame
        activeDrawPlayer={2}
        turnStartPlayer={2}
        facePlayerTwoPrompts
        playerOne={{
          player: 1,
          atlasCount: 18,
          spellbookCount: 31,
          cemeteryCount: 0,
          banishedCount: 0,
        }}
        playerTwo={{
          player: 2,
          displayName: 'Geomancer',
          atlasCount: 16,
          spellbookCount: 26,
          cemeteryCount: 1,
          banishedCount: 0,
          canDrawAtlas: true,
          canDrawSpellbook: true,
          onDrawAtlas: () => {},
          onDrawSpellbook: () => {},
        }}
      >
        <div>Battlefield</div>
      </BattlefieldPlaymatFrame>,
    )

    expect(markup).toContain('data-seat-facing="player-two"')
    expect(markup).toContain('Your Turn Begins')
    expect(markup).toContain('Draw a Site')
    expect(markup).toContain('Draw a Spell')
  })

  it('removes opponent deck piles from the portrait playmat rail', () => {
    const markup = renderToStaticMarkup(
      <BattlefieldPlaymatFrame
        compactOpponentDecks
        playerOne={{
          player: 1,
          atlasCount: 18,
          spellbookCount: 31,
          cemeteryCount: 4,
          banishedCount: 3,
        }}
        playerTwo={{
          player: 2,
          atlasCount: 20,
          spellbookCount: 28,
          cemeteryCount: 2,
          banishedCount: 1,
        }}
      >
        <div>Battlefield</div>
      </BattlefieldPlaymatFrame>,
    )

    expect(markup).toContain('data-opponent-decks-compact="true"')
    expect(markup.match(/data-player="2"/g)).toHaveLength(3)
    expect(markup).toContain('Open Player 2 cemetery, 2 cards')
    expect(markup).toContain('Open Player 2 banished, 1 card')
    expect(markup).not.toContain('Player 2 Atlas')
    expect(markup).not.toContain('Player 2 Spellbook')
  })
})
