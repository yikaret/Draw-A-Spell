# Quest Avatar ranking

The first quest ends at **the Elementalist**. The [printed Avatar](https://sorcerytcg.com/cards/elementalist) adds one threshold of every element without spending mana, tapping, drawing a particular card, or committing to a special deck construction rule. That does not grant extra mana. It makes more of the Spellbook viable earlier, which is the strongest reliable starting advantage under this Quest rubric.

This is a design ranking of printed abilities, not a tournament tier list. It isolates the Avatar's contribution in an otherwise ordinary duel; it does not assume a favorable matchup, a perfect opening, a specialized combo, or the AI's ability to pilot the card. No Avatar is necessarily strongest in every match. For example, [Ironclad](https://sorcerytcg.com/cards/ironclad) is excellent against repeated small hits; [Necromancer](https://sorcerytcg.com/cards/necromancer) makes new bodies without spending a card; and [Harbinger](https://sorcerytcg.com/cards/harbinger) can discount and deploy minions aggressively, but its starting squares are random. [Geomancer](https://sorcerytcg.com/cards/geomancer) and [Archimago](https://sorcerytcg.com/cards/archimago) have powerful engines once their board or cemetery is ready.

## How the score works

Each Avatar gets a judgment from 0 to 5 in four categories. Zero means the printed card offers no meaningful advantage on the axis; five means the effect is exceptionally reliable or impactful on that axis.

| Category | Weight | What it asks |
| --- | ---: | --- |
| Access | 35% | Can an ordinary deck use this without waiting for a particular draw, board state, or matchup? |
| Tempo | 30% | How big is the net board, combat, card, or resource advantage after costs? |
| Persistence | 20% | Can it repeat or stay relevant over a long match? |
| Versatility | 15% | Does it help several practical lines of play? |

The resulting 100-point score gives tiers S (88+), A (73–87), B (58–72), and C (below 58). The full list covers the 36 Avatars in the playable catalog and lives in [the Quest catalog](../src/quest/catalog.ts), which also supplies the in-game ranking. The rest of the roster is ranked but not presented as playable in this first four-encounter chapter.

## Why the order plays differently

The Sorcerer starts with an Air/Earth precon: cheap minions, card draw, straightforward damage, and a few larger finishers. Its 30 Atlas sites and 60 Spellbook cards use the same name-based rarity limits as constructed decks. The four opponents also use fixed 30/60 lists with legal rarity counts.

1. **Flamecaller — The Cinder Road.** A direct attack teaches fast board development. The opponent starts at 14 life.
2. **Geomancer — The Valley of Roots.** Recognize and contest a growing economy before larger threats appear. The opponent starts at 17 life.
3. **Necromancer — The Hollow Procession.** The first full-life challenge adds recurring bodies, cemetery plays, and longer fights.
4. **Elementalist — The Fourfold Throne.** The full-life boss uses its extra elemental access and a mixed Spellbook. Its difficulty comes from the deck and printed Avatar ability, not altered card rules.
