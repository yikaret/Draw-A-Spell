# Official Sorcery rules reference

The in-game Codex is generated from the complete public data payload published at
<https://sorcerytcg.com/codex>. It includes the Codex terms, their subentries, and
card-specific FAQs. The reference snapshot is separate from gameplay automation;
updating reference text does not by itself implement a rule in the game engine.

`public/sorcery_rules.sources.json` records retrieval date, source checksum, source
update date, counts, the official changelog, and the current rulebook links.

## Refresh

Run `node scripts/sync-sorcery-codex.mjs` with network access. To regenerate from a
previously downloaded official page, run:

```sh
node scripts/sync-sorcery-codex.mjs --html /tmp/sorcery-codex-current.html --as-of 2026-10-14
```

An optional `--cards /path/to/official-cards.json` argument uses the public Sorcery
API card names/slugs to label the FAQs. Without it, names come from the existing
bundled card pool. This does not update card statistics or artwork URLs.

The importer only parses JSON from the public page; it does not execute remote
scripts. It refuses incomplete responses, resolves long text references, and
preserves grid examples as row-by-row text for the current Codex reader.

## October 2026 baseline

The official October 12 update changes available mana to current controlled
sources minus mana spent this turn. Effects that say “gain” mana remain independent
sources for their stated duration even if their originating card leaves the realm.

Silence removes printed abilities and prevents spellcasting. Abilities granted
from other sources remain, as do previously acquired Stealth and Ward marks.
Stealth, Ward, and Lance now trigger when a card enters the realm; Silence or
Disabled at that point prevents their printed triggers. Disabled removes existing
Stealth and Ward marks.

Trap sites enter face down as the matching Ordinary draft site. Their paid Trap
ability follows normal activated-ability timing. Disarm reveals without resolving,
Reset turns face down, and Reactivate pays and resolves a face-up trap again.

Other reviewed additions include Outerbound, Protected from X, Leave, oversized
teleportation, additional summoning costs, Fly, and movement-path examples. The
updated card FAQs cover the mana changes plus Vindictive Nation, Saint of
Redemption, Cloud City, Thin Ice, Lord of Fear, Sir Gawain, and Smokestacks of Gnaak.

No authenticated Discord source was accessible during this update. Discord-only
claims have not been imported or represented as verified rulings. The official
public Codex and published rulebook are the authority for this snapshot.

## Reviewed card text refresh

The October 14 card comparison used the official public API at
<https://api.sorcerytcg.com/api/cards>. The source SHA-256 was
`8731f6087c91335b7fa74defce8eace358497e5160e8e5ba2c0d975e4f127da9`.

Canonical `guardian.rulesText` was corrected for Occult Ritual, Mirage, Lord of
Lies, Coy Nixie, Haystack, The Apex of Babel, Maze Minotaur, and Flagellant.
Smokestacks of Gnaak uses the October FAQ's explicit instruction to treat its
ability as “Other nearby sites are silenced.” Original printing metadata and
artwork slugs are retained.

This is a reviewed selection, not a wholesale API replacement. The API currently
contains apparent anomalies such as Druid's back-side text in its primary engine
record and life values on non-Avatar cards. Those values were not imported.
