# Bureau of Occult Control: audit boundaries

The [card/path inventory](bureau-access-audit.tsv) records named tests, passive reads and a reproducible catalog scope check. These are finite regression boundaries, not a certificate for every possible interaction.

## What the publisher says

- The [official Bureau FAQ](https://sorcerytcg.com/cards/bureau_of_occult_control), also preserved under “Bureau of Occult Control — Card FAQ” in `public/sorcery_codex.csv`, defines access as a **card leaving** a cemetery or collection (including banishment). Looking and adding cards do not count.
- The player pays a separate (2) when putting the accessing ability on the storyline, before it resolves. That payment covers the whole effect, not one card at a time, and casting-cost reductions do not reduce it. If the player declines, independent parts of the same effect still happen. The publisher names Feast for Crows and Adept Illusionist as examples.
- A spell cast from the cemetery must have its access paid before it is cast. Ghostfire's eventual self-banishment is not another opportunity to refuse access. Wormelow Tump does not prevent this player cost; see also the Codex entry [Protected from X](https://sorcerytcg.com/codex/2a4648bf-d6e6-4167-ac6b-2ee30f393d86).

## Declaration window changed in this pass

Six Magics previously charged or asked for access inside `ability.resolve()`, after cast reactions. A real cast of **Feast for Crows, Raise Dead, Pendragon Legacy, Rescue, Return to Nature, or Corpse Explosion** now settles the ordinary spell cost and separate permission on declaration. Every nested cast has its own decision. The resolver consults that snapshot instead of recharging or re-offering access if the Bureau subsequently enters/leaves; independent clauses still resolve. Wormelow protection and the physical cards’ availability are still rechecked when moving them.

`src/mechanicCastDeclaration.test.ts` replays Sturmgeist killing each of those six spells’ casters: accepted access has already been spent but the corpse is untouched. Three live Feast for Crows replays remove/add the Bureau during the named-card prompt after paid, declined, and unrestricted declarations. The independent hand/Spellbook searches do not depend on paying for the cemetery.

Previously, opening a native cemetery or Captain-plundered Magic could spend mana before the player confirmed a valid cast. Preparation no longer pays: a canceled Ghostfire direction, invalid Corpse Explosion intersection, and canceled tile confirmation leave the spell's origin and mana intact. A legal cast needs enough for its actual spell cost **and** the separate fee, even if another effect pays for the cast in life. Casting the plundered Corpse Explosion and dealing multiple corpses requires a single access payment for the whole cast. Physical card ownership survives exchanging cemeteries with Mismanaged Mortuary (separate regressions in `src/mechanicMortuaryCasting.test.ts`).

Captain's non-Magic loot is also verified in `src/mechanicPlunderPayment.test.ts`: minion, artifact and aura placement no longer spends the fee on canceled setup. Imposter’s physical mask selection reserves both its (3) activation and the separate (2); cancelling, a vanished mask or insufficient combined funds spend neither. Legion of Gall offers the access decision before its controller sees the chosen collection; even without paying it privately shows that collection. When access is permitted it banishes exactly three, or all if fewer.

## Multiple physical Bureaus: implemented interpretation

Each functioning physical site imposes its own (2) player cost. Two copies therefore cost (4), regardless of who controls them. The FAQ's one-payment-per-effect language distinguishes one effect from the number of cards removed; it does not say that a second card's passive text ceases to apply. Three cards from two cemeteries still cost (4) with two Bureaus, not (8) or (12). Abilities suppressed before declaration do not contribute. Once committed, changing the board during an interrupt does not reprice the effect. Declining or having too little available does not collect a partial fee.

This is the simulator's tested interpretation, not an official two-Bureau ruling. The [January follow-up](https://discord.com/channels/769359301466652693/878464163612086282/1464280044699521054) and [November discussion](https://discord.com/channels/769359301466652693/878464163612086282/1575285000104837121) did not establish a definitive answer in the messages reviewed. If the publisher rules otherwise, update `bureauAccessFee` and the aggregate-quote cases in `src/bureauInterruptedSpellTriggers.test.ts`.

## What the interruption tests cover

All 42 previously source-only entries now have directed production-path regressions. The [spells and triggers](bureau-interrupt-spells.tsv), [artifact actions and activations](bureau-interrupt-actions.tsv), and [sites and replacement effects](bureau-interrupt-sites.tsv) list the precise event replayed. Cases include real Sturmgeist and Enchantress reactions, paused decisions, changing Bureau sources, cancellation and replacement of physical cards. A held-choice replay is not described as a combat interrupt.

A scan against the frozen publisher text identified two additional references: [Kairos the Archivist](bureau-interrupt-extra.tsv) restores physical cards and pays once per effect; Nanurluk only reads its cemetery and pays nothing. Run `node scripts/check-bureau-inventory.mjs /path/to/publisher-cards.json` to repeat the wording check. This closes the identified Bureau access finding, not unrelated rules on every card named in the inventory.
