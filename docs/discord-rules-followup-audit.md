# DrawASpell rules follow-up audit

Baseline: production release source `e6c33028`. Implementation checkout: `/private/tmp/das-animated-core-release` on `codex/animated-core-release`. This is a rolling engineering log. “Fixed” means a local implementation with a regression; it does not imply a deployment. A passing sample is not proof that every combination of cards works.

Audit method: record the Discord date and card or official Codex reference where available. Reproduce through a user-facing engine action in an isolated game, keep a named regression for each correction, and run nearby tests before starting the next batch. Track both confirmed problems and behaviors tested that already agree with the ruling.

## Batch 1 — November 30, October 31, and August 31 archive follow-up

- **Perilous Bridge and hooks.** A projectile may cross the Bridge; a grounded unit pulled by Grapple Shot or Meat Hook may not. Covered flight, suppression, controller-relative top edges, Magellan Globe seams, and first arrival of an oversized Meat Hook target. `src/discordHookMovement.test.ts`
- **Disabled combat.** Hyperparasite can attack its carried enemy without dropping it. The disabled captive may receive the strike but cannot counterstrike, spend a Lance, or keep Ward or Stealth. `src/discordBaneAndDisabledCombat.test.ts`
- **Bane of Aventis.** Snapshots and de-duplicates nearby Warded minions before applying any control changes, including currently friendly minions. Covered King of the Realm in both tile orders, expiring Betrayal, oversized units, and already-disabled captives. `src/discordBaneAndDisabledCombat.test.ts`
- **Tabula Rasa.** Preserve normal conjuring to an allied site or unit, with the optional cast directly into a minion’s hands. Regression coverage: empty allied site, choosing ordinary conjuring in the presence of an enemy minion, correct region, no direct cast to an opposing Avatar, and Realm-Eater retaining its printed site attack without gaining Immobile. `src/tabulaRasaCasting.test.ts`
- **The Doom of Dilmun and The Pallid Bust.** Recognize printed immunity when “modified” appears in a list, and prevent forbidden granted abilities and subtypes. Actual Genesis and Pick Up confirm that Doom still carries the artifact, while an ordinary bearer receives its copied abilities. `src/doomDilmunPallidBust.test.ts`
- **Already matches:** Bane's ordinary control grant persists after Bane leaves play and does not change the card’s original owner. Two Sir Perceval copies keep separate chosen sites.

Batch verification: **3,053 passed across 245 suites**; TypeScript and `git diff --check` passed.

## Batch 2 — November 30 evening, November 28, October 31, and nearby engine checks

- **Already matches — Boulevard of Bones timing.** Fields of Phyxis's ongoing Silence prevents the trigger. Leadworks's Genesis Silence applies after the opposing Boulevard summons its Skeleton. Aqueduct provides the ordinary no-Silence control. `src/discordEntryTiming.test.ts`
- **Fixed — Archangel Michael.** A Root Spider can disable Michael after he takes his Genesis step. The shared one-sided strike executor now checks Disabled at the strike; Michael no longer damages the Avatar at that destination and loses his Ward correctly. `src/discordEntryTiming.test.ts`
- **Already matches — Gargantula and Ward.** Her nontargeted cocoon drags and disables the Warded enemy; Disable removes its Ward mark. `src/discordEntryTiming.test.ts`
- **Already matches — Tabula Rasa and pending Disable.** Conjuring it onto an already-disabled minion suppresses Disable. Destroying the artifact before expiry restores the effect; destroying it after expiry does not. `src/tabulaRasaDisable.test.ts`
- **Fixed — River Rapids.** A push stays in the original region, needs an actual connected seam, and cannot take a grounded unit through Perilous Bridge. Covered underwater pushes, Voidwalk, Airborne, and silenced bridges. `src/discordPolarRapids.test.ts`
- **Fixed — Polar movement.** Polar Explorers immediately grants a same-location, same-region allied unit the top/bottom seam, including when its first step brings it to the Explorer. Printed Polar movement stops with Silence and obeys Flat Realm Society. `src/discordPolarRapids.test.ts`
- **Fixed — Monks of Kobalsa's Ward exception.** Eligible Ward effects (including Doctor Demetrius and Pilgrim's Shrine) accept the Monks. Ward absorbs a hit; unrelated equipment cannot change their power or keywords. `src/monksWardException.test.ts`
- **Fixed — disabled Airborne.** Grounded attackers can select and damage disabled airborne minions. Printed and equipment-granted Airborne return after Disable ends without modifying the stored card. `src/discordBaneAndDisabledCombat.test.ts`

Batch verification: **3,082 passed across 249 suites**; TypeScript and `git diff --check` passed.

## Batch 3 — neighboring mechanics and additional archive sampling

- **Fixed — Gargantula and Snowball.** Bodies cannot be dragged or carried along the ground through a live Perilous Bridge. Snowball’s projectile continues when a passenger is stopped; oversized passengers translate from the contacted square rather than snapping their anchors to it. Snowball counts only surviving occupants at the endpoint and terminates after one true Globe circuit. `src/discordDragCarryGeometry.test.ts`
- **Fixed — Lord of Fear.** A disabled Lord no longer blocks a lone defender. An active Lord still blocks a genuinely lone defender; one reinforcement is legal if the original target stays. `src/basicCombatParticipation.test.ts`
- **Fixed — Betrayal log.** Reports the controller after the temporary effect ends and other control effects are reconciled; it no longer claims a Bane-protected minion switched sides. `src/discordBaneAndDisabledCombat.test.ts`
- **Fixed — Tabula Rasa and Avatar bearers.** Equip or reactivate the tablet to clear a preexisting Ward and suppress equipment grants such as Seven-League Boots, without silencing the Avatar or preventing it from carrying artifacts. Removing the tablet restores ongoing effects, not the lost Ward. `src/tabulaRasaCasting.test.ts`
- **Fixed — Outerbound and Magellan Globe (November 13).** Tests check the adjacency of actually connected squares, disable an edge minion when the Globe closes the realm, and allow an active Flat Realm Society to stop the closure. `src/discordOuterboundPermafrost.test.ts`
- **Already matches — Permafrost and Hyperparasite (November 13).** Releasing a captive does not end Disable at Permafrost; moving it off the site ends that retained Disable. `src/discordOuterboundPermafrost.test.ts`

Batch verification: **3,101 passed across 251 suites**; TypeScript and `git diff --check` passed.

## Batch 4 — equipment, enlargement, and boundary checks

- **Fixed — The Rack and entry (November 13).** An Avatar with 3+ power cannot stretch into active Gnome Hollows. A legal stretch triggers entry abilities and Cerberus can follow if it can enter, but the stretch is not a move and does not traverse a border. General oversized Transform/Jormungand was debated but is not established by the Rack-specific ruling. `src/discordRackStretch.test.ts`
- November 21 and 30: a judge confirmed that Flat Realm Society stops Sissi Marksmen’s crossed-edge projectile (an existing passing test). I did not find a settled ruling in the sampled thread on whether its permissions extend to Grapple Shot, Meat Hook, or a projectile shot by another unit via Bone Spear. No change based solely on that discussion.
- **Already matches — Toolbox and Silence (October 13).** A Silenced bearer cannot cast from Toolbox. Silence applied while choosing a card also stops the cast before collection removal, payment, or sacrifice. `src/discordOctoberSilence.test.ts`
- **Fixed — Vivien and printed Ward (October 13).** Vivien acquires the printed Ward entry trigger from Paladins of Bazia even if their old mark is gone. She never copies a granted Ward mark from another unit, and she does not gain the copied trigger while Silenced. `src/discordOctoberSilence.test.ts`
- **Fixed — Tabula Rasa and Truesight Crossbow.** Suppress the Crossbow's direct Ranged and Stealth-detection fallbacks until the tablet leaves. `src/tabulaRasaCasting.test.ts`
- **Fixed — native Automatons and Acid Rain.** The same physical card's artifact and unit records now share printed Silence, without treating Disable as Silence. Covered Iron Man Talus's two immunities and Hemogolem's damage sharing. `src/nativeAutomatonSilence.test.ts`
- **Fixed for a declared one-step Move & Attack — oversized Polar travel.** A qualifying 2×2 can take the temporary seam step and immediately settle on a nearest legal side; the controller chooses on a tie. Defending, intercepting and striking use the settled board; the attacker cannot strike elsewhere or while disabled. Covered both Polar Explorers and Ruler of Thul, and prevented tapping for an illegal projected footprint. `src/discordOversizedPolarAction.test.ts`

Batch verification before the oversized Polar action work: **3,116 passed across 254 suites**; TypeScript and `git diff --check` passed.

## Final interaction cross-check

- A disabled flyer stops at a live Perilous Bridge when pulled on the ground, but its former flying status never makes the border block a genuine teleport. Added a combined regression to `src/discordHookMovement.test.ts`.
- The mixed targeted run covered board combat, forced movement, Outerbound/Permafrost, Silence and Infusion Factory bearer rules: **63 passed across five suites**, with no additional discrepancy from that sample.
- Final integration: **3,129 tests passed across 255 files** with no exclusions. TypeScript (`tsc --noEmit`) and `git diff --check` passed.

## Follow-up list at the November 30 checkpoint

- Oversized movement over a movement-only Polar seam is covered for a declared single-step Move & Attack. **Defend, intermediate/multi-step routes, and Steps granted by spells** still use the older path planner and do not get the temporary-footprint choice. Those paths need separate integration tests and design for choosing a side without exposing an illegal destination to other effects. [As If Connected Codex](https://sorcerytcg.com/codex/78dc99c6-354e-4bb0-86d6-e2f62bcb1e5b)
- The sampled Discord discussion did not settle Sissi Marksmen's non-Ranged projectile permissions or whether the Rack's enlargement ruling extends to a Jormungand transformation. Those interpretations were not changed without stronger rules evidence.
- This audit sampled active and historic discussions and tested nearby interactions; it does not certify every card combination. No production deployment or commit was made.

## December 1 release follow-through

These are DrawASpell's table rulings. The underlying rules and card text are published; the publisher has not, to our knowledge, ruled on the exact two combinations below.

1. **Sissi Marksmen — permission follows the shooter.** Its printed permission applies any time Sissi itself shoots a projectile, not only to its basic Ranged shot. Throwing a projectile is synonymous with shooting one. Grapple Shot's chosen ally shoots, Meat Hook's bearer shoots, and Bone Spear's caster shoots from the sacrificed Undead's location. This covers the top and bottom only, and Flat Realm Society still prevents that crossing. It changes the projectile's path only. A hook or Grapple Shot cannot drag a unit through an otherwise disconnected edge, and an effect that requires arrival does not occur. [Grapple Shot](https://sorcerytcg.com/cards/grapple_shot) · [Meat Hook](https://sorcerytcg.com/cards/meat_hook) · [Bone Spear](https://sorcerytcg.com/cards/bone_spear) · [Synonymous Phrases](https://sorcerytcg.com/codex/fdac6723-8fb2-4a1c-9e1c-c64cdb167bce)
2. **The Rack and Jormungand — explicit stretch entry is not a normal transform.** The Rack's FAQ says an Avatar stretching into a new location enters it without moving: an Avatar with 3+ power still cannot stretch into an active Gnome Hollows. A Skeleton Shapeshifted into Jormungand becomes the same game object with the new card's outer footprint. It no longer occupies its original interior square. That footprint change is not a summon, movement, or new entry, so it does not trigger Genesis or entry effects, accrue summoning sickness, or fail solely because the rim includes Gnome Hollows. [The Rack and FAQ](https://sorcerytcg.com/cards/the_rack) · [Transform](https://sorcerytcg.com/codex/c27cbd3f-39d3-46b0-8133-37063e86df7e) · [Enter](https://sorcerytcg.com/codex/5b927a70-2900-4f83-bcf3-595f5a5f4212) · [Jormungand](https://sorcerytcg.com/cards/jormungand)

Release regressions:

- **Sissi Marksmen:** `src/sissiProjectileSeam.test.ts` checks ordinary and magic projectiles, a thrown projectile, separate Bone Spear shooter and origin, Flat Realm Society, scoring, and the difference between hitting and arriving after a pull.
- **Jormungand / The Rack:** `src/jormungandTransform.test.ts` exercises normal Shapeshift casting, immediate footprint indexing, preserved identity and carried artifacts, no entry or summon triggers, and the immutable form rejecting another Shapeshift. The new form cannot keep pre-existing Ward or Stealth. `src/discordRackStretch.test.ts` keeps the Rack-specific Gnome Hollows and Cerberus entry controls.
- **2×2 Polar travel:** `src/discordOversizedPolarAction.test.ts` expands the single-step fix to multi-step Move & Attack, Defend, Second Wind, Tactical Move, Whirling Blades, and Leap Attack. The side choice resolves before another step or combat. Irregular footprints and simultaneous exchanges do not use the 2×2 planner. [As If Connected](https://sorcerytcg.com/codex/78dc99c6-354e-4bb0-86d6-e2f62bcb1e5b)

December release verification: **3,155 tests passed across 257 files**, including 26 new cases since the November 30 checkpoint. TypeScript and the production build passed.

## December 8–10 follow-up

Compared the [December discussions](https://discord.com/channels/769359301466652693/878464163612086282) with the published card text and Codex, then checked the game actions or focused regressions that apply.

- **Animated Ice Age and Silence.** An animated aura retains its aura type. Disabling or silencing itself does not erase the effect already being applied. An independent source can still suppress it. [Effects Cannot Remove Themselves](https://sorcerytcg.com/codex/aa624e74-7c3e-4622-8471-03e05b576c52?sub=d7f8566cf01c) · `src/remainingAurasSites2026.test.ts`
- **Mesmerism.** A legal control transfer leaves the target's owner, tap state, and existing marks alone. Doom of Dilmun's protection from modification does not prevent a change of controller. A hostile Ward can still stop a legal targeted effect. [Ownership and Control](https://sorcerytcg.com/codex/40fc4dfb-0290-4f9e-9f98-4ad5b28ccc8f) · `src/mesmerismRules.test.ts`
- **Flaming Sword.** Ward prevents damage to the struck unit, not the strike's splash. Each other enemy at that location takes the modified splash amount, subject to its own defenses. [Flaming Sword](https://sorcerytcg.com/cards/flaming_sword) · `src/phase04FireWaterAudit.test.ts`
- **Redmane Hyena and Gilman House.** The resolved permanent Demon and +2 power modifiers follow the same minion when its physical card is replaced. The alternate form uses its own printed base power; wounds and readiness are not reset. [Transform](https://sorcerytcg.com/codex/c27cbd3f-39d3-46b0-8133-37063e86df7e) · `src/bureauSiteInterrupts.test.ts`
- **Poison Nova.** Use the actual caster's nearby locations, including when a buried Omphalos casts it instead of an Avatar. A connected realm seam does not connect different regions. `src/poisonNovaRules.test.ts`
- **No change — Jormungand and Magellan Globe.** DrawASpell retains its physical-perimeter interpretation; the Globe adds connections, not a different Jormungand footprint. This remains an engine interpretation of the unresolved discussion, not a published interaction ruling. `src/jormungandTransform.test.ts`

Other checked behaviors already match the discussion: entering Smokestacks loses to an older active Smokestacks; Sphere of Animosity stops Pathfinder's move without undoing the site play; Realm-Eater clears one digestion per activation; and Archimago pays Bureau access separately from the copy's casting cost. Common Sense puts a searched card into hand without drawing, so Garden of Eden does not block it.

## December 13–14 — combat, deck searches, and nearby effects

- **Dodge Roll.** An active Avatar at Death's Door can still dodge. The attack misses if the target leaves the battle location; the reaction is paid for once. Tested with zero and one life in `src/discordDecember14Rules.test.ts`.
- **Grim Reaper and Black Mass.** An opposing Haystack limits the searching player to the top three cards even when searching the opponent's deck. Reaper still searches hand and cemetery and shuffles the Spellbook. Black Mass only bottoms the inspected remainder. See `src/mechanicGrimReaper.test.ts` and `src/auditPhase02BEffects.test.ts`.
- **Ground Slam.** An animated 2×2 aura can strike the selected site on its footprint. Center the splash there, not on the aura's anchor, and count each other unit once. See `src/remainingAurasSites2026.test.ts`.
- **Persecutor.** Choose among tied first steps on the shortest legal paths to reachable Evils. A failed search does not spend the once-per-turn choice. See `src/discordDecember14Rules.test.ts`.
- **Sparkmage.** Its own location is nearby; Sparkmage itself is not an eligible victim. Use the caster's region and apply Lethal from Poisonous Dagger to positive damage, without creating a strike. At zero Air the engine still deals no damage, including with Panpipes and Drums; that particular interaction remains an interpretation, not a confirmed ruling. See `src/discordDecember14Rules.test.ts`.
- **Humming Hummocks.** “Nearby allies” means units, including active animated bodies, not ordinary gear, auras, or sites. Covered Acid Rain, Atlantean Fate, Blightstone, Polar Shift, Terraform, and Infusion Factory in `src/remainingAurasSites2026.test.ts`, `src/phase02GapClosure.test.ts`, and `src/remainingGeometry2026.test.ts`.

## December 15 — private hands, temporary abilities, and shared locations

Reviewed [rules-questions](https://discord.com/channels/769359301466652693/878464163612086282) through 10:21 a.m. HST. Discord discussions are leads, not errata. New gameplay checks are in `src/discordDecember15Rules.test.ts` and `src/remainingMinions2026.test.ts`.

- **[Bearserker](https://discord.com/channels/769359301466652693/878464163612086282/1582332631276720249).** Its alternative transformation needs the player's own hand, not spells held by Runeling, Morgana, or Omphalos. The private caster can still summon it normally for five. The same restriction applies to AI choices.
- **[Shapeshift](https://discord.com/channels/769359301466652693/878464163612086282/1582391975867449517).** Engine interpretation of Disabled: the ally has to perform the transformation itself, unlike Pollimorph. Check both at selection and after revealing the forms; do not consume a form if the ally became disabled.
- **[Imposter](https://discord.com/channels/769359301466652693/878464163612086282/1582480324309418030).** Tabula Rasa suppresses the granted mask abilities. Removing it restores an unbroken mask, but damage during suppression still ends the mask. A blocked activation spends nothing.
- **[The Void](https://discord.com/channels/769359301466652693/878464163612086282/1582491350626996295).** The printed site adds a region without merging its physical layers. Ancient Dragon and Draconian Bonekite can reach its surface. Craterize already reached both layers. A bare void still has no surface.
- **Group submersion.** Move the eligible group before checking survival, then resolve all drownings together. With Sister Stefánia silencing Coy Nixie and Sea Witch, all three drown regardless of order; Ward does not prevent drowning. Reproduced and tested both orders with Thin Ice, Call of the Sea and Wrath of the Sea. Vatn Draconis, The Flood and The Great Drowning of Men share that resolution.
- **Already correct.** [Grim Reaper receives kill credit](https://discord.com/channels/769359301466652693/878464163612086282/1582489663824859169) as either tapper of Payload Trebuchet, without giving the shot Lethal, and for each [Whirling Blades strike](https://discord.com/channels/769359301466652693/878464163612086282/1582489140845477951). The attacker's controller can split damage between War Horse and the defending Avatar. Court of Equity raises Animist's payment, not Spirit power. Also checked pushing a carried Rolling Boulder and breaking Frozen Horror's Stealth on its summon turn.
