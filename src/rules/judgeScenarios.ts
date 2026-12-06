type ScenarioPlayer = 1 | 2;
type ScenarioRegion = 'surface' | 'underground' | 'underwater' | 'void';
type ScenarioCard = { name: string; pid: ScenarioPlayer };
type ScenarioPlacement = ScenarioCard & { tile: number };
type ScenarioArtifact = ScenarioPlacement & { bearer?: 'avatar'; region?: ScenarioRegion; startsAnimated?: true };

export type JudgeScenario = {
  id: string;
  title: string;
  question: string;
  procedure: string;
  expected: string;
  sourceUrl: string;
  engineNote?: string;
  sites: readonly ScenarioPlacement[];
  units: readonly (ScenarioPlacement & { region?: ScenarioRegion })[];
  artifacts?: readonly ScenarioArtifact[];
  tokens?: readonly (Omit<ScenarioPlacement, 'name'> & { name: 'Bruin' })[];
  hand: readonly ScenarioCard[];
  drawPiles?: readonly ScenarioCard[];
  actingPlayer?: ScenarioPlayer;
  turnNumber?: number;
};

// These are starting positions, not scripted rulings: subsequent actions go through the normal engine.
// Use printed card names and the standard 5×4 board numbering (P1 Avatar at 18, P2 Avatar at 3).
export const JUDGE_SCENARIOS: readonly JudgeScenario[] = [
  {
    id: 'witching-hour-avatar',
    title: 'Witching Hour and your Avatar',
    question: 'Does Witching Hour give your Avatar Airborne and +1 power?',
    procedure: 'Choose Run with rules and cast Witching Hour from Player 1’s hand. Open Review to compare the Avatar on tile 18 and Apprentice Wizard on tile 13 with Field Laborers on tile 14.',
    expected: 'Your Avatar and Apprentice Wizard each gain Airborne and +1 power for this turn. Avatars are Spellcasters and count as allies. Your Field Laborers and opposing units are unaffected.',
    sourceUrl: 'https://sorcerytcg.com/cards/witching_hour',
    sites: [
      { name: 'Spire', pid: 1, tile: 18 },
      { name: 'Windmill', pid: 1, tile: 13 },
      { name: 'Valley', pid: 1, tile: 14 },
      { name: 'Ruins', pid: 2, tile: 3 },
      { name: 'Spire', pid: 2, tile: 8 },
    ],
    units: [
      { name: 'Apprentice Wizard', pid: 1, tile: 13 },
      { name: 'Field Laborers', pid: 1, tile: 14 },
      { name: 'Apprentice Wizard', pid: 2, tile: 8 },
    ],
    hand: [{ name: 'Witching Hour', pid: 1 }],
    actingPlayer: 1,
    turnNumber: 3,
  },
  {
    id: 'gargantula-talamh',
    title: 'Gargantula and Talamh Dreig',
    question: 'Can Gargantula cocoon a minion that cannot be moved by force?',
    procedure: 'Choose Run with rules and cast Gargantula to tile 13, next to Talamh Dreig on tile 8. Choose Talamh Dreig if prompted. Retry from the checkpoint and cast Gargantula directly to tile 8 instead.',
    expected: 'Across different tiles, Talamh Dreig stays on tile 8 and is not cocooned. At the same location, Gargantula can cocoon it without moving it.',
    sourceUrl: 'https://sorcerytcg.com/cards/gargantula',
    sites: [
      { name: 'Valley', pid: 1, tile: 18 },
      { name: 'Steppe', pid: 1, tile: 13 },
      { name: 'Windmill', pid: 1, tile: 8 },
      { name: 'Stream', pid: 1, tile: 14 },
      { name: 'Valley', pid: 2, tile: 3 },
    ],
    units: [{ name: 'Talamh Dreig', pid: 2, tile: 8 }],
    hand: [{ name: 'Gargantula', pid: 1 }],
    actingPlayer: 1,
    turnNumber: 3,
  },
  {
    id: 'overflow-water-site',
    title: 'Overflow and Mirror Realm',
    question: 'Can Overflow play a Mirror Realm because it could become a copy of a Water site?',
    procedure: 'Run with rules and cast Overflow from Player 1’s hand. Check the optional site picker, then choose Stream or skip. Retry to try the other choice.',
    expected: 'Draw Stream from the Atlas. Stream may be played on a legal tile without tapping the Avatar; Mirror Realm stays in hand because it does not have Water affinity there.',
    sourceUrl: 'https://sorcerytcg.com/cards/overflow',
    sites: [
      { name: 'Pond', pid: 1, tile: 18 },
      { name: 'Stream', pid: 1, tile: 13 },
      { name: 'Valley', pid: 1, tile: 14 },
      { name: 'Valley', pid: 2, tile: 3 },
    ],
    units: [],
    hand: [{ name: 'Overflow', pid: 1 }, { name: 'Mirror Realm', pid: 1 }],
    drawPiles: [{ name: 'Stream', pid: 1 }],
    actingPlayer: 1,
    turnNumber: 3,
  },
  {
    id: 'thin-ice-submerge',
    title: 'Thin Ice and Submerge',
    question: 'What happens when minions with and without Submerge break Thin Ice together?',
    procedure: 'Choose Run with rules and end Player 1’s turn with both minions atop Thin Ice on tile 13. Draw for Player 2, then open Review or check the Underwater view and Player 2’s cemetery.',
    expected: 'Muck Lampreys (2 power) and Sedge Crabs (3 power) meet the 5-power trigger. Muck Lampreys survives underwater because it has Submerge; Sedge Crabs lacks Submerge and dies.',
    sourceUrl: 'https://sorcerytcg.com/cards/thin_ice',
    sites: [
      { name: 'Stream', pid: 1, tile: 18 },
      { name: 'Thin Ice', pid: 1, tile: 13 },
      { name: 'Stream', pid: 2, tile: 3 },
    ],
    units: [
      { name: 'Muck Lampreys', pid: 1, tile: 13 },
      { name: 'Sedge Crabs', pid: 2, tile: 13 },
    ],
    hand: [],
    drawPiles: [{ name: 'Stream', pid: 2 }],
    actingPlayer: 1,
    turnNumber: 3,
  },
  {
    id: 'sturmgeist-interrupts-magic',
    title: 'Sturmgeist interrupts Kiss of Death',
    question: 'What happens if Sturmgeist kills the caster before the Magic resolves?',
    procedure: 'Run with rules. Tap Kiss of Death in hand, confirm Cast, then select Field Laborers (P2). The lab picks Apprentice Wizard on tile 13 as the caster. Sturmgeist starts diagonally across on tile 7.',
    expected: 'Pay for Kiss of Death and declare the target. Sturmgeist moves onto tile 13 and strikes the Wizard. The Wizard dies, Field Laborers survives, and the spent spell goes to the cemetery.',
    sourceUrl: 'https://sorcerytcg.com/cards/sturmgeist',
    sites: [
      { name: 'Valley', pid: 1, tile: 18 }, { name: 'Spire', pid: 1, tile: 13 },
      { name: 'Windmill', pid: 1, tile: 14 }, { name: 'Valley', pid: 2, tile: 3 },
      { name: 'Spire', pid: 2, tile: 7 },
    ],
    units: [
      { name: 'Apprentice Wizard', pid: 1, tile: 13 }, { name: 'Field Laborers', pid: 2, tile: 13 },
      { name: 'Sturmgeist', pid: 2, tile: 7 },
    ],
    hand: [{ name: 'Kiss of Death', pid: 1 }],
  },
  {
    id: 'valor-sturmgeist-bottomless-pit',
    title: 'Valor draws Sturmgeist to Bottomless Pit',
    question: 'If Valor pulls Sturmgeist off the attacked site, does the original fight still happen?',
    procedure: 'Run with rules. On P1’s turn, select Sturmgeist on tile 18 and use Move + Attack to attack the Valley on tile 13. As P2, defend with Field Laborers from tile 14, then choose Cast Valor. P2’s Sorcerer on tile 3 is the caster. Retry and decline Valor to compare.',
    expected: 'Field Laborers moves to Valley and taps. Sturmgeist reacts to Valor by stepping onto Bottomless Pit at tile 8. It survives because it is Airborne and strikes P2’s Sorcerer for 3. Valor gives the Laborers +4 power for the turn and goes to the cemetery. The attack fails: neither unit strikes in the original fight, and both remain tapped at their new locations.',
    sourceUrl: 'https://sorcerytcg.com/codex/c0fbcbae-e6a5-4048-b925-f2219ad43662',
    sites: [
      { name: 'Valley', pid: 1, tile: 18 },
      { name: 'Valley', pid: 2, tile: 3 }, { name: 'Bottomless Pit', pid: 2, tile: 8 },
      { name: 'Valley', pid: 2, tile: 13 }, { name: 'Valley', pid: 2, tile: 14 },
    ],
    units: [
      { name: 'Sturmgeist', pid: 1, tile: 18 },
      { name: 'Field Laborers', pid: 2, tile: 14 },
    ],
    hand: [{ name: 'Valor', pid: 2 }],
    actingPlayer: 1,
  },
  {
    id: 'hibernal-legion-floodplain',
    title: 'Floodplain and a disabled site',
    question: 'Can a frozen site still provide mana or elemental affinity?',
    procedure: 'On P1’s turn, activate Floodplain on tile 14 and flood Humble Village on tile 13. Compare the threshold readout, then end both turns (P2 can draw a site). Activate Floodplain on the Village again.',
    expected: 'The first flood supplies Water in addition to the Village’s Earth. Hibernal Legion disables the Village when P1 ends their turn. While disabled it contributes no mana or affinity, even if Floodplain targets it again.',
    sourceUrl: 'https://sorcerytcg.com/codex/08fff20b-76c1-45c3-b13f-989202cdacf0',
    sites: [
      { name: 'Valley', pid: 1, tile: 18 }, { name: 'Humble Village', pid: 1, tile: 13 },
      { name: 'Floodplain', pid: 1, tile: 14 }, { name: 'Valley', pid: 2, tile: 3 },
    ],
    units: [{ name: 'Hibernal Legion', pid: 1, tile: 13 }],
    hand: [],
    drawPiles: [{ name: 'Stream', pid: 2 }, { name: 'Stream', pid: 1 }],
  },
  {
    id: 'free-city-defends-airborne',
    title: 'Free City defends against Clamor of Harpies',
    question: 'Can Free City defend against an Airborne attacker even though it cannot attack one?',
    procedure: 'Run with rules on P2’s turn. Move Clamor of Harpies from tile 6 to tile 7 and attack Shrine of the Dragonlord Automaton. At the Defend prompt, select Free City. Choose Withdraw to keep the Shrine out of the fight. You can also reload and have the Harpies attack Free City itself.',
    expected: 'Free City can defend on tile 7 despite the Harpies having Airborne. Free City strikes for 3 and destroys them. P1 loses 3 life when the Harpies strike Free City, which remains in play. If you withdrew the Shrine it survives unharmed. Free City still cannot initiate an attack against Airborne enemies on the surface.',
    sourceUrl: 'https://sorcerytcg.com/codex/c7c182e2-629c-4e65-a9a0-97feff983a3d',
    sites: [
      { name: 'Valley', pid: 1, tile: 18 }, { name: 'Free City', pid: 1, tile: 7 },
      { name: 'Infusion Factory', pid: 1, tile: 8 },
      { name: 'Valley', pid: 2, tile: 3 }, { name: 'Valley', pid: 2, tile: 6 },
    ],
    units: [{ name: 'Clamor of Harpies', pid: 2, tile: 6 }],
    artifacts: [{ name: 'Shrine of the Dragonlord', pid: 1, tile: 7, startsAnimated: true }],
    hand: [],
    actingPlayer: 2,
  },
  {
    id: 'key-to-the-city-poisoned-well',
    title: 'Key to the City protects from Poisoned Well',
    question: 'Does site protection prevent direct life loss?',
    procedure: 'Tap P1’s Sorcerer to play a site. Place Poisoned Well at tile 8, next to P2’s controlled tile 3. P2’s Avatar is carrying Key to the City.',
    expected: 'P2’s Avatar loses no life. The Key protects its bearer from the Well’s site ability, even though that ability is life loss rather than damage.',
    sourceUrl: 'https://sorcerytcg.com/codex/2a4648bf-d6e6-4167-ac6b-2ee30f393d86',
    sites: [
      { name: 'Valley', pid: 1, tile: 18 }, { name: 'Valley', pid: 1, tile: 13 },
      { name: 'Valley', pid: 2, tile: 3 },
    ],
    units: [],
    artifacts: [{ name: 'Key to the City', pid: 2, tile: 3, bearer: 'avatar' }],
    hand: [{ name: 'Poisoned Well', pid: 1 }],
  },
  {
    id: 'blaze-stop',
    title: 'Blaze trails resolve when movement stops',
    question: 'Does Blaze damage units during a path or when movement ends?',
    procedure: 'Cast Blaze on your Field Laborers at tile 13. Move the Laborers north two steps to tile 3 and choose Abstain. Review the two departed tiles.',
    expected: 'Once the Laborers stop, the enemy minions on tiles 13 and 8 take 2 magic damage. Units at tile 3 are not on the trail.',
    sourceUrl: 'https://sorcerytcg.com/codex/a8c1b7eb-e60a-4087-8715-ea6799593ea2',
    sites: [
      { name: 'Steppe', pid: 1, tile: 18 }, { name: 'Valley', pid: 1, tile: 13 },
      { name: 'Valley', pid: 1, tile: 8 }, { name: 'Valley', pid: 2, tile: 3 },
    ],
    units: [
      { name: 'Field Laborers', pid: 1, tile: 13 }, { name: 'Bosk Troll', pid: 2, tile: 13 },
      { name: 'Autumn Unicorn', pid: 2, tile: 8 },
    ],
    hand: [{ name: 'Blaze', pid: 1 }],
  },
  {
    id: 'lady-iseult-bruin',
    title: 'Lady Iseult saves Bruin from dying',
    question: 'Can a token rescued by Lady Iseult be cast again from hand?',
    procedure: 'As P2, cast both Lightning Bolts at tile 8, where Bruin is the only unit. Lady Iseult is next door at tile 9. Check the log and P1’s hand and cemetery.',
    expected: 'Iseult replaces Bruin’s death. Bruin would return to hand, but is banished as a token instead. No minion death is recorded.',
    sourceUrl: 'https://sorcerytcg.com/codex/c0a4c32b-5894-4821-ae03-172b1358d5d9',
    sites: [
      { name: 'Valley', pid: 1, tile: 18 }, { name: 'Valley', pid: 1, tile: 8 },
      { name: 'Valley', pid: 1, tile: 9 }, { name: 'Spire', pid: 2, tile: 3 },
      { name: 'Valley', pid: 2, tile: 2 }, { name: 'Valley', pid: 2, tile: 4 },
      { name: 'Valley', pid: 2, tile: 1 },
    ],
    units: [{ name: 'Lady Iseult', pid: 1, tile: 9 }],
    tokens: [{ name: 'Bruin', pid: 1, tile: 8 }],
    hand: [{ name: 'Lightning Bolt', pid: 2 }, { name: 'Lightning Bolt', pid: 2 }],
    actingPlayer: 2,
  },
  {
    id: 'major-explosion-grid',
    title: 'Major Explosion hits all four Mountain Giant locations',
    question: 'How much damage does an oversized minion take from the grid?',
    procedure: 'Cast Major Explosion from P1’s Avatar at tile 18 and center it on tile 13. The Giant occupies tiles 13, 14, 18, and 19.',
    expected: 'The Giant takes 7 + 5 + 5 + 3 = 20 damage in one event. The Avatar on the orthogonal tile 18 takes 5, not 3.',
    sourceUrl: 'https://sorcerytcg.com/codex/7f57fe26-eac3-45a4-b449-994fef47d872',
    sites: [
      { name: 'Steppe', pid: 1, tile: 18 }, { name: 'Steppe', pid: 1, tile: 13 },
      { name: 'Valley', pid: 1, tile: 12 }, { name: 'Valley', pid: 1, tile: 17 },
      { name: 'Valley', pid: 1, tile: 14 }, { name: 'Valley', pid: 1, tile: 19 },
      { name: 'Valley', pid: 1, tile: 8 }, { name: 'Valley', pid: 2, tile: 3 },
    ],
    units: [{ name: 'Mountain Giant', pid: 2, tile: 13 }],
    hand: [{ name: 'Major Explosion', pid: 1 }],
  },
  {
    id: 'king-krakalak-grid',
    title: 'King Krakalak counts both Mountain Giant locations',
    question: 'Does the King’s grid damage stack across an oversized footprint?',
    procedure: 'Summon King Krakalak to P1’s tile 12. The Mountain Giant occupies tiles 13, 14, 18, and 19. Inspect the Giant after the Genesis ability.',
    expected: 'The site on tile 12 becomes Rubble. The Giant takes 3 at tile 13 plus 3 at tile 18, for 6 total.',
    sourceUrl: 'https://sorcerytcg.com/codex/7f57fe26-eac3-45a4-b449-994fef47d872',
    sites: [
      { name: 'Steppe', pid: 1, tile: 18 }, { name: 'Steppe', pid: 1, tile: 13 },
      { name: 'Steppe', pid: 1, tile: 12 }, { name: 'Valley', pid: 1, tile: 17 },
      { name: 'Valley', pid: 1, tile: 14 }, { name: 'Valley', pid: 1, tile: 19 },
      { name: 'Valley', pid: 1, tile: 8 }, { name: 'Valley', pid: 1, tile: 7 },
      { name: 'Valley', pid: 2, tile: 3 },
    ],
    units: [{ name: 'Mountain Giant', pid: 2, tile: 13 }],
    hand: [{ name: 'King Krakalak', pid: 1 }],
  },
  {
    id: 'kythera-and-black-cat',
    title: 'Kythera and Black Cat choose a random result',
    question: 'Which player decides the Salmon roll when both effects apply?',
    procedure: 'On P1’s Avatar at tile 18, activate Salmon of Knowledge — Study. Kythera was staged after the enemy Cat. Choose 20 in the single outcome picker.',
    expected: 'Only P1 is asked. The current roll is 20, the Salmon is banished, and P1 draws three spells. The engine does not roll before the choice or save it for a later action.',
    sourceUrl: 'https://sorcerytcg.com/codex/aa624e74-7c3e-4622-8471-03e05b576c52',
    engineNote: 'The newest applicable passive effect wins under the Codex’s general timestamp rule; the publisher has not clarified this exact card pairing separately.',
    sites: [
      { name: 'Stream', pid: 1, tile: 18 }, { name: 'Valley', pid: 1, tile: 13 },
      { name: 'Spire', pid: 2, tile: 3 }, { name: 'Spire', pid: 2, tile: 8 },
    ],
    units: [{ name: 'Salmon of Knowledge', pid: 1, tile: 18 }, { name: 'Black Cat', pid: 2, tile: 8 }],
    artifacts: [{ name: 'Kythera Mechanism', pid: 1, tile: 18, bearer: 'avatar' }],
    hand: [],
    drawPiles: [{ name: 'Lightning Bolt', pid: 1 }, { name: 'Blaze', pid: 1 }, { name: 'Firebolts', pid: 1 }],
  },
  {
    id: 'combat-deathrite-random-discard',
    title: 'Kythera and Black Cat: random discards',
    question: 'Who chooses the random card when Men of Leng strikes an Avatar or Pookas dies?',
    procedure: 'Run with rules as P1. Use Move + Attack with Men of Leng on tile 8 and strike P2’s Avatar on tile 3. Choose a face-down Spell or Site slot. Retry and cast Lightning Bolt at tile 13 to test Pookas’ Deathrite. To test Black Cat instead, use Drop Artifact on P1’s Avatar before either action.',
    expected: 'Both effects discard exactly one card from P2’s hand. P1’s newer Kythera Mechanism chooses, or P1’s Black Cat chooses if the Mechanism is no longer carried. Options show card backs, not names; the chosen card is revealed only as it enters P2’s cemetery.',
    sourceUrl: 'https://sorcerytcg.com/codex/aa624e74-7c3e-4622-8471-03e05b576c52',
    engineNote: 'The newer applicable effect wins under the Codex’s general timestamp rule. The Kythera Mechanism FAQ on Court Jester confirms that determining an opponent’s discard does not reveal their hand.',
    sites: [
      { name: 'Spire', pid: 1, tile: 18 }, { name: 'Valley', pid: 1, tile: 13 },
      { name: 'Valley', pid: 1, tile: 8 }, { name: 'Spire', pid: 2, tile: 3 },
      { name: 'Valley', pid: 2, tile: 1 },
    ],
    units: [
      { name: 'Men of Leng', pid: 1, tile: 8 }, { name: 'Pookas', pid: 1, tile: 13 },
      { name: 'Black Cat', pid: 1, tile: 1 },
    ],
    artifacts: [{ name: 'Kythera Mechanism', pid: 1, tile: 18, bearer: 'avatar' }],
    hand: [{ name: 'Lightning Bolt', pid: 1 }, { name: 'Firebolts', pid: 2 }, { name: 'Stream', pid: 2 }],
    drawPiles: [{ name: 'Valley', pid: 1 }, { name: 'Valley', pid: 2 }],
  },
  {
    id: 'amethyst-core-bodach-betrayal',
    title: 'Amethyst Core: carrying, disabling, and control',
    question: 'Who gets the Core’s mana and Air when an Automaton is carried or changes controller?',
    procedure: 'Run with rules on P2’s turn. Open Bodach Bogeyman’s actions at tile 8, choose Snatch Weaker Enemies, select Amethyst Core Automaton, and confirm. On Bodach, choose Drop Riders and confirm the Core again. Then cast Betrayal from P2’s hand on tile 8. To see the temporary control expire, end P2’s turn and draw a site for P1.',
    expected: 'P1 starts with 1 Air; P2 starts with 5 available mana and no Air. While Bodach disables the Core, neither player gets the bonus: P1’s Air drops to 0 and P2’s mana stays at 5. Dropping the Core restores P1’s Air. Betrayal gives P2 control of the same Core: after spending 5, P2 has 1 available mana and 1 Air. At turn end the Core returns to P1, who starts with 4 mana (3 sites + the Core) and 1 Air.',
    sourceUrl: 'https://sorcerytcg.com/codex/08fff20b-76c1-45c3-b13f-989202cdacf0',
    sites: [
      { name: 'Valley', pid: 1, tile: 18 }, { name: 'Valley', pid: 1, tile: 13 },
      { name: 'Infusion Factory', pid: 1, tile: 12 },
      { name: 'Steppe', pid: 2, tile: 2 }, { name: 'Steppe', pid: 2, tile: 3 },
      { name: 'Steppe', pid: 2, tile: 4 }, { name: 'Infusion Factory', pid: 2, tile: 7 },
      { name: 'Valley', pid: 2, tile: 8 },
    ],
    units: [{ name: 'Bodach Bogeyman', pid: 2, tile: 8 }],
    // Two factories keep the Core animated on both sides of the forced step.
    artifacts: [{ name: 'Amethyst Core', pid: 1, tile: 13, startsAnimated: true }],
    hand: [{ name: 'Betrayal', pid: 2 }],
    drawPiles: [{ name: 'Valley', pid: 1 }],
    actingPlayer: 2,
  },
  {
    id: 'key-to-the-city-bodach',
    title: 'Bodach disables an animated Key to the City',
    question: 'Does Key to the City still provide mana or protect itself from site abilities while Bodach carries it?',
    procedure: 'Run with rules on P2’s turn. Select Bodach Bogeyman on tile 8, open Full Actions, and choose Snatch Weaker Enemies. Check Key to the City Automaton and press Submit. Play Red Desert from P2’s hand on tile 9 and choose Valley (tile 8) for its Genesis. Check the Game Log, end P2’s turn, then draw a site to see P1’s mana. Reload and repeat, using Drop Riders before Red Desert to compare.',
    expected: 'While carried and disabled, the animated Key and Bodach each take 1 damage. P1 begins the next turn with 3 mana from their 3 sites; P2 never gains mana from the Key. If released before Genesis, the Key takes no site damage and P1 instead starts with 4 mana. Bodach still takes 1 damage: it did not inherit the Key’s protection by carrying it.',
    sourceUrl: 'https://sorcerytcg.com/codex/08fff20b-76c1-45c3-b13f-989202cdacf0',
    sites: [
      { name: 'Valley', pid: 1, tile: 18 }, { name: 'Valley', pid: 1, tile: 13 },
      { name: 'Infusion Factory', pid: 1, tile: 12 },
      { name: 'Valley', pid: 2, tile: 3 }, { name: 'Valley', pid: 2, tile: 8 },
      { name: 'Infusion Factory', pid: 2, tile: 7 },
    ],
    units: [{ name: 'Bodach Bogeyman', pid: 2, tile: 8 }],
    // Keep the same physical Key animated both before and after the pickup.
    artifacts: [{ name: 'Key to the City', pid: 1, tile: 13, startsAnimated: true }],
    hand: [{ name: 'Red Desert', pid: 2 }],
    drawPiles: [{ name: 'Valley', pid: 1 }],
    actingPlayer: 2,
  },
  {
    id: 'purge-juggernaut-movement',
    title: 'Purge Juggernaut moves after the turn-start choice',
    question: 'Does selecting a destination complete the Juggernaut’s rampage?',
    procedure: 'End P2’s turn. On P1’s turn-start prompt, send Purge Juggernaut from tile 13 to tile 8. A second legal destination on tile 14 forces the choice to appear.',
    expected: 'The tapped Juggernaut moves to tile 8 and kills Search Party there. It does not kill itself. P1 can then choose their normal draw.',
    sourceUrl: 'https://sorcerytcg.com/codex/bff36deb-d447-49d9-b909-d64417f6e045',
    sites: [
      { name: 'Valley', pid: 1, tile: 18 }, { name: 'Valley', pid: 1, tile: 13 },
      { name: 'Valley', pid: 1, tile: 14 }, { name: 'Valley', pid: 2, tile: 8 },
      { name: 'Valley', pid: 2, tile: 3 },
    ],
    units: [{ name: 'Search Party', pid: 2, tile: 8 }],
    artifacts: [{ name: 'Purge Juggernaut', pid: 1, tile: 13, startsAnimated: true }],
    hand: [],
    drawPiles: [{ name: 'Stream', pid: 1 }],
    actingPlayer: 2,
  },
];
