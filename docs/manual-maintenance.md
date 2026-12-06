# Edit DrawASpell without AI tools

Open the project folder in your editor. Start at [src/main.tsx](../src/main.tsx), then open [src/App.tsx](../src/App.tsx). Use **Find in Files** to search for `MANUAL GUIDE:`. These comments mark the main entry points and say which code owns each job. Search by function name as you work; line numbers change when you edit.

## Find the right code

| What you want to change | Where to start |
| --- | --- |
| Logo, navigation, and Local/Online switch | [LobbyShell.tsx](../src/ui/lobby/LobbyShell.tsx) for the layout; `Landing` in [App.tsx](../src/App.tsx) for the title, artwork, and button actions. |
| Lobby appearance on desktop and phones | [lobby.css](../src/ui/lobby/lobby.css). Keep new lobby styles under the lobby classes so they don't change the game board. |
| Local deck choices, AI/hotseat options, and Start Match | `localLobbyDashboard`, `renderLobbyDeck`, and `handleStart` inside `Landing` in [App.tsx](../src/App.tsx). Match setup is separate from the game it launches. |
| Online Create/Join, invite links, and chat | [OnlineLobby.tsx](../src/ui/lobby/OnlineLobby.tsx) displays the room list. Search `openRoomSetup`, `onlineRoomPanel`, and `landingChatPanel` in [App.tsx](../src/App.tsx). Room setup only appears when needed. |
| First-visit intro | [LandingIntroCinematic.tsx](../src/ui/presentation/LandingIntroCinematic.tsx) for the sequence; [landingIntroVisit.ts](../src/landingIntroVisit.ts) for the browser's first-visit flag. |
| Deck library, workshop, or starter decks | [DeckLibrary.tsx](../src/ui/lobby/DeckLibrary.tsx) renders saved and starter decks. [DeckCardGallery.tsx](../src/ui/lobby/DeckCardGallery.tsx) renders the filter bar and artwork grid; search and sorting live in `DeckBuilder` in [App.tsx](../src/App.tsx). Tapping cards in the gallery or [trays](../src/ui/lobby/DeckBuildTrays.tsx) opens [DeckCardActionPicker.tsx](../src/ui/lobby/DeckCardActionPicker.tsx), which uses the combat menu skin. Both the picker and drag-to-tray run through `commitDeckCard` and [deckCardActions.ts](../src/ui/lobby/deckCardActions.ts); only adding copies assigns new IDs. Keep constructed-format warnings at the Save/Use step. [curiosaImport.ts](../src/curiosaImport.ts) parses imports; [decks.ts](../decks/decks.ts) lists starter decks. |
| Avatar ability ownership | In [App.tsx](../src/App.tsx), `registerAbility` defines an Avatar's hooks, while the action that calls each hook supplies the acting player. Use the explicit-player prompt helpers when the chooser is not necessarily the active player, and keep private deck names out of the shared log. Dragonlord's public set-aside reference lives on the deck, not in its cards; [dragonlordSetup.ts](../src/rules/dragonlordSetup.ts) documents its text format. |
| Spell casts and Avatar triggers | `magicResolutionLifecycle` in [App.tsx](../src/App.tsx) runs cast reactions like Sturmgeist and checks whether the spell still has a source. `handleCardPlayed` records the cast once when it commits. [spells.ts](../src/abilities/spells.ts) runs Magic effects; its optional lifecycle distinguishes a real cast from an effect that wasn't cast. For targeted Magic, declare a legal target before reactions and recheck that same target at resolution. |
| Disabled sites, flooding, and protection | In [App.tsx](../src/App.tsx), `siteIsDisabled`, `siteProvidesForPlayer`, and `threshold` gate site resources; `applyFloodplainFlood` applies the Flooded ability. Keep printed-only Silence separate from Disable. A site's non-damage life-loss effects must check the recipient's site protection as well. |
| Stop effects, damage grids, and random choices | `moveUnitTo` and the movement-path helpers in [App.tsx](../src/App.tsx) record Blaze departures and resolve a trail at a stop. [locationDamage.ts](../src/rules/locationDamage.ts) totals damage across distinct occupied locations before checking for deaths. Use `chooseRandomOutcome` for an effect that explicitly rolls or chooses randomly; await a player-controlled result before applying the outcome. |
| Game board, portrait controls, and 3D effects | `Board` and `BoardCell` in [App.tsx](../src/App.tsx); [PortraitLayoutShell.tsx](../src/ui/layout/PortraitLayoutShell.tsx) for the phone layout; [ThreeBattlefield.tsx](../src/ui/presentation/ThreeBattlefield.tsx) for the 3D presentation. |
| Clicking, tapping, or dragging a card | `handleHandCardClick` prepares the play, `onCellClick` resolves the pending board target, and `dropHandCardToBoard` connects a drag to the same flow in [App.tsx](../src/App.tsx). For an immediate cast, the local hand and host relay both await its prompts before publishing the settled board. `resolveImmediateSpell` rechecks the same card, caster, and target if a mounted hand prompt outlives a snapshot refresh. |
| Turn order, movement, combat, and deaths | In [App.tsx](../src/App.tsx), search `startGameWithConfig`, `beginTurn`, `endTurn`, `neighborsFor`, `moveUnitTo`, `resolveMoveAndAttack`, `fight`, and `damageUnit`. `maybeOfferValor` is called only when a real ally finishes Defend. After reactions, combat must recheck the attacker's original battle location without undoing any taps or movement. For cards leaving the realm, look for `sendToCemetery` and `destroyArtifact`. |
| Card data, spell effects, and triggers | In [App.tsx](../src/App.tsx), search `mapRowToCard`, `placeSite`, or `handleUnitSummoned`. Magic dispatch goes through [spells.ts](../src/abilities/spells.ts). Search the card name and its uppercase spell code to find its resolver and tests. |
| AI decisions and profiles | In [App.tsx](../src/App.tsx), `toAiState` builds the acting seat's view, `cpuEngineRootActions` asks the board what pieces can actually do, and `applyCpuActionToGame` carries out the chosen action. [Public combat](../src/ai/cpu/publicCombat.ts) recognizes urgent finishes and escapes using [bounded search](../src/ai/cpu/tacticalSearch.ts). [BasicCPU](../src/ai/cpu/BasicCPU.ts) ranks ordinary plays with the selected [profile](../src/ai/profiles). See the [tactical planner notes](ai-tactical-planning.md) before extending the forecast. |
| Public rooms and rematches | [OnlineLobby.tsx](../src/ui/lobby/OnlineLobby.tsx) draws public seats and active games. [The room Worker](../worker/ws/src/index.ts) enforces visibility, spectator permissions, and seat recovery. [rematch.ts](../src/net/rematch.ts) keeps consent tied to the finished match; `mpStartMatchAsHost` in [App.tsx](../src/App.tsx) starts a fresh game with its original decks only after both players opt in. |
| Avatar Quest, opponents, loot, and the merchant | [quest/catalog.ts](../src/quest/catalog.ts) defines the decks, ranks and encounters; [quest/match.ts](../src/quest/match.ts) connects them to normal matches and tracks each original enemy card's loot roll. [quest/progress.ts](../src/quest/progress.ts) owns the separate per-profile local save, unlocks, equipment and merchant trade. [quest/QuestLadder.tsx](../src/quest/QuestLadder.tsx) displays the ladder. Search `recordQuestOutcome` in [App.tsx](../src/App.tsx) for how wins bank rewards, and `QUEST_MERCHANT_STOCK` for the merchant's offers. |
| Championship study | [championship/model.ts](../src/championship/model.ts) prepares new matches from published finalist decklists, not recorded moves. |
| Rules Lab and scenario checkpoints | In [App.tsx](../src/App.tsx), search `buildJudgeScenarioGame`, `judgeScenarioSettled`, and `runJudgeScenario`. Setup places pieces without playing them; Run uses the normal rules engine. [judgeScenarios.ts](../src/rules/judgeScenarios.ts) defines preset positions and explicitly flags known gaps; [scenarioComparison.ts](../src/rules/scenarioComparison.ts) reports differences and new log lines; [scenarioSnapshots.ts](../src/rules/scenarioSnapshots.ts) handles local saved state. Do not send these snapshots through multiplayer. |
| Online connection, state sync, or saved profiles | Search `mpStartSession` and `applyHostIntentRef` in [App.tsx](../src/App.tsx). [mpTypes.ts](../src/net/mpTypes.ts) describes messages, [mpClient.ts](../src/net/mpClient.ts) handles the socket, and [worker/ws/src/index.ts](../worker/ws/src/index.ts) handles Cloudflare room relay and profile storage. |
| Artwork quality or missing images | [artworkQuality.ts](../src/artworkQuality.ts) stores the setting; [artworkSources.ts](../src/artworkSources.ts) chooses the image. See the [image delivery guide](image-delivery-guide.md) for CDN publishing and original/optimized files. |

## Rules Lab tabletop setup

From Local or **Learn & more**, choose **Rules Lab** to open the realm with rules paused. Tap a tile to edit a piece or place a catalog card. Tap a pile or choose **Cards & zones** to move a card between either player's hand, deck, collection, and board zones. A portable artifact can be placed on the ground or attached to a valid bearer. **Lab tools** holds prepared scenarios, settings, and checkpoints. Choose **Run with rules** when ready; the toolbar can pause again once pending choices have settled.

The Lab can use the normal table's [fullscreen control](../src/ui/layout/useTableFullscreen.ts) because it expands the document, not just the board. [JudgeTilePanel.tsx](../src/rules/JudgeTilePanel.tsx) and [LabCardMover.tsx](../src/ui/presentation/LabCardMover.tsx) keep tile and card choices separate. [labTransfer.ts](../src/rules/labTransfer.ts) applies local, paused edits while preserving physical card ownership. Transfers do not play cards, pay mana, or fire Genesis or Deathrites; only adding from the catalog creates new cards. Do not enable these editing controls in online games.

## Trace one problem before editing

**Spellbook peeks:** Search `canLookAtSpellbookTop` and `presentPrivateSpellbookCard` in [App.tsx](../src/App.tsx). Merlin and Cradle of Etherrum share this preview without exposing the card in the game log or snapshots. The host verifies the actual acting seat and turn before sending a face; [privateSpellbookPeek.ts](../src/net/privateSpellbookPeek.ts) checks that the receiving seat is still allowed to see it. A closed connection interrupts the preview rather than displaying it on the host or restoring it from a stale request. Casting through Merlin still uses the normal spell checks.

The normal table and Rules Lab share [useTableFullscreen.ts](../src/ui/layout/useTableFullscreen.ts). Fullscreen targets the document so menus and prompts stay visible; only show the control when the browser supports it. The Lab's [tile picker](../src/rules/JudgeTilePanel.tsx) measures the selected tile on screen and uses the same action-row styles as combat. [twoPointFiveD.css](../src/ui/presentation/twoPointFiveD.css) governs their shared appearance; [judgeTilePanel.css](../src/rules/judgeTilePanel.css) handles the Lab picker’s size and position.

**Building a Rules Lab position:** From Local, choose **Rules Lab** to open the realm in setup mode. Tap a tile to edit a piece there or bring in a card. Tap a pile to edit it, or use **Cards & zones** to find something in another hand, deck, or zone. When placing a portable artifact, choose the ground or a bearer at the destination. Choose **Run with rules** to play the position; **Pause to edit** brings the setup controls back after pending decisions finish. Saved positions, prepared scenarios, and state comparisons are under **Lab tools**.

For code changes, start at `blankRulesLabStart` (direct entry) and `describeJudgeTile` (tile contents) in [App.tsx](../src/App.tsx). [JudgeTilePanel.tsx](../src/rules/JudgeTilePanel.tsx) shows actions for the selected piece; [LabCardMover.tsx](../src/ui/presentation/LabCardMover.tsx) chooses a source and destination. Keep the final transfer checks in [labTransfer.ts](../src/rules/labTransfer.ts): setup relocates an actual card, preserving ownership, without casts, payments, or death triggers. Only catalog additions create new cards. Never enable this editor in online games.

1. Reproduce it in a local match. Keep the game log and note the card, tile, region, and turn.
2. If a control is hidden or overlaps, start with the component or stylesheet. If an action is visible but fails, follow its handler to the rules instead.
3. For a card rule, look for an existing `*.test.ts` by card or mechanic. Printed text, the Codex reference, and the executable rule are separate: editing one does not update the others. See the [rules reference guide](rules-reference-sync.md).
4. Prefer the existing shared rule for moving, dealing damage, or sending a card to the cemetery. Those helpers also preserve triggers, card identity, and logs. A card's owner and its current controller can differ.
5. For a triggered ability that says “may,” give its controller a way to decline even when only one option is legal. In a test, check that declining leaves mana and card zones intact, including any access fees. Route the prompt to the player who makes the choice, not necessarily the player whose turn it is.
6. For online issues, test both seats. The guest sends action requests; the host applies the game rules. Don't use a guest display change to work around a rule or send private hands to the other seat.

For Altar of Malachai, start at `applyAvatarDamage`, then follow `settleOrQueueDeathBlows` and `resolvePendingDeathBlows` in [App.tsx](../src/App.tsx). The pending choice lives on the game state so the AI can finish committing its action and the host can ask the right player before determining a winner. A First Strike can pause and resume the fight, and reaching Death’s Door alone does not trigger the Altar.

For Men of Leng and Pookas, follow `discardRandomCardFromHand` and `resolvePendingRandomDiscards`. The host queues required hand choices before opening a modal; it resolves those choices against the published board. The chooser receives card backs, never the opponent's hand contents. Pookas' physical card moves to its owner's zone after the Deathrite resolves.

Edit source files under `src/`, `decks/`, or `worker/ws/src/` as appropriate. Don't edit `dist/` or `node_modules/`: a build or dependency install can replace them. Use the catalog and artwork scripts for generated data and manifests.

## Run, test, and release

From the project folder, run `npm ci` if the dependencies aren't installed yet. Then:

```sh
npm run dev        # Open the Local URL printed by Vite.
npx tsc --noEmit   # Check TypeScript without writing a build.
npx vitest run     # Run the full suite (or add a test filename for a focused run).
```

After edits to audited engine files or the card pool, run `npm run audit:catalog` and then `npm run audit:catalog:check`. This refreshes the audit's source locations and checksums. A passing audit shows the catalog's links to the implementation; it does not test every rules interaction.

Use GitHub `main` as the baseline for new web changes. To set up a fresh checkout, run `npm ci`, then `npm run dev`. The card artwork comes from the CDN; the repo keeps test fixtures, UI images, and artwork inventories, not the full artwork archive. Dependencies and built files can be regenerated and should not be added to Git.

For a **web preview**, first make sure it's safe to regenerate your local `dist/`, then use a non-`main` branch name in Cloudflare:

```sh
npm run build:cf
node scripts/prune-cf-app-assets.mjs
npx wrangler pages deploy dist --project-name drawaspell --branch manual-preview
```

Open the preview URL Cloudflare prints before publishing. Check it on a phone as well as desktop. `npm run cf:pages:deploy` publishes directly to **live drawaspell.com**, not to a preview. Normal UI and game updates use the Pages project only; the artwork project and multiplayer Worker have separate deploy commands. Review what you are committing and keep keys or recovery codes out of the repository.

To ship a normal web iteration, test and commit the change, publish with `npm run cf:pages:deploy`, verify the live site, and push the same source commit to GitHub. A Git push alone does not publish the site. Only publish to the artwork project from a checkout with the complete original artwork library.
