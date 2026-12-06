import { createHash } from 'node:crypto';
import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { createServer } from 'vite';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const AUDIT_DATE = '2026-11-20';

// Human-reviewed follow-up to literal-name leads, not a completeness waiver.
// Every anchor is checked against the current source before reporting it.
const FAMILY_REVIEWS = {
  'Accursed Desert': {
    asOf: '2026-11-23',
    explanation: 'Its shared Genesis breaks Ward on the surface at nearby squares, including its own square.',
    anchors: ['if (/^Accursed (?:Tower|Desert)$/i.test(name', 'breakWardsAt(g, nx, ny)'],
    tests: ['src/cardAuditFollowup.test.ts'],
  },
  ...Object.fromEntries(['Mix Aer', 'Mix Aqua', 'Mix Ignis', 'Mix Terra'].map(name => [name, {
    asOf: '2026-11-23',
    explanation: 'The shared bearer menu maps the four Mix artifacts to their elements. The Factory regression verifies that a self-sacrificing Automaton cannot pass its caster discount to another unit.',
    anchors: ['const mixArtifactElements =', 'function addBearerArtifactActions(', 'addMixCharge(g, pid, liveBearer, mixElement)'],
    tests: ['src/infusionFactoryBearer.test.ts'],
  }])),
  'A Yeti So Shy': {
    explanation: 'Outerbound is handled by the shared printed-rules disable check; interior placement does not gain printed Stealth.',
    anchors: ['function minionDisabledWithoutPermafrost(', 'export function handleUnitSummoned('],
    tests: ['src/catalogFamilyAudit.test.ts', 'src/releasedMinions2026.test.ts'],
  },
  'Älvalinne Dryads': {
    explanation: 'Its printed circled generic mana is parsed into providesGeneric and counted by the active, non-disabled minion resource engine.',
    anchors: ['function parseProvidesGeneric(', 'function baseManaForPlayer('],
    tests: ['src/catalogFamilyAudit.test.ts'],
  },
  ...Object.fromEntries(['Arid Desert','Remote Desert','Red Desert','Vast Desert'].map(name=>[name,{
    asOf:'2026-11-25',
    explanation:'A single family dispatcher resolves the mandatory nearby site target; the site, not the minions, is targeted. The source, surface, connected borders and Ward are checked in the shared resolver.',
    anchors:['function isDesertName(', 'if (isDesertName(name))', 'function resolveDesertDamageGenesis('],
    tests:['src/catalogFamilyAudit.test.ts','src/desertKoboldsProjectileFallback.test.ts','src/closureSites.test.ts'],
  }])),
  // A registered code is not a pointer to its implementation. Anchor the actual
  // resolver: some now live in App rather than in the generated Magic table.
  ...Object.fromEntries([
    ['Baptize',"code: 'BAPTIZE',",'Site selection and surface/submerged Ward.'],
    ['Telekinesis',"registerSpell({code:'TELEKINESIS'",'The actual caster takes a legal physical artifact.'],
    ['Trial by Fire',"if(code==='TRIAL_BY_FIRE'){damageUnit",'Declared nearby minion receives three damage.'],
    ['Trial by Water',"code: 'TRIAL_BY_WATER',",'The ally submerges a nearby minion; survival is checked.'],
    ['Waypoint Portal',"registerSpell({code:'WAYPOINT_PORTAL'",'Two distinct site selections establish a temporary link.'],
    ['Tithe',"code: 'TITHE',",'The controller draws sites from the Atlas.','src/abilities/spells.impl.generated.ts'],
    ['Vanishment',"code: 'VANISHMENT',",'Eligible allied minions gain Stealth and their controller draws a spell.','src/abilities/spells.impl.generated.ts'],
    ['Windblast',"registerSpell({code:'WINDBLAST'",'Snapshots forced moves and defers movement reactions for the whole group.'],
    ['Undead Ambush',"code:'UNDEAD_AMBUSH'",'Declares the enemy and summons a simultaneous group at adjacent sites.'],
    ['Border Militia',"code:'BORDER_MILITIA'",'Summons at distinct allied border sites using the shared simultaneous token and tax handler.'],
  ].map(([name,anchor,explanation,file])=>[name,{
    asOf:'2026-11-25',explanation,anchors:[{file:file??'src/App.tsx',anchor}],
    tests:[['Windblast','Undead Ambush','Border Militia'].includes(name)?'src/closureBoardSpells.test.ts':'src/closureMagic.test.ts'],
  }])),
  'Autumn River': {
    explanation: 'The seasonal River family opens a one-card, zero-draw look decision; the single-card overlay offers Top and Bottom. The regression verifies opening the decision, not clicking both rendered buttons.',
    anchors: ['if (isSeasonalGenesisRiver(name))', 'const isSeasonalGenesisRiver =', 'function beginLookAtTopCards(', 'function LookXOverlay('],
    tests: ['src/catalogFamilyAudit.test.ts'],
  },
  'Spring River': {
    explanation: 'The seasonal River family opens a one-card, zero-draw look decision; the single-card overlay offers Top and Bottom. The regression verifies opening the decision, not clicking both rendered buttons.',
    anchors: ['if (isSeasonalGenesisRiver(name))', 'const isSeasonalGenesisRiver =', 'function beginLookAtTopCards(', 'function LookXOverlay('],
    tests: ['src/catalogFamilyAudit.test.ts'],
  },
  'Summer River': {
    explanation: 'The seasonal River family opens a one-card, zero-draw look decision; the single-card overlay offers Top and Bottom. The regression verifies opening the decision, not clicking both rendered buttons.',
    anchors: ['if (isSeasonalGenesisRiver(name))', 'const isSeasonalGenesisRiver =', 'function beginLookAtTopCards(', 'function LookXOverlay('],
    tests: ['src/catalogFamilyAudit.test.ts'],
  },
  Elementalist: {
    explanation: 'Its setup hook installs one extra affinity of each element for its own controller only; the shared threshold calculation includes that player-specific bonus.',
    anchors: ["registerAbility('Elementalist',", 'export function threshold('],
    tests: ['src/catalogFamilyAudit.test.ts'],
  },
  'Lone Tower': {
    explanation: 'The tower-name table marks its Site card for singleton Genesis; placement counts that exact tower name and grants one temporary mana only for its first controlled copy.',
    anchors: ['const LONE_TOWER_NAMES =', 'function handleTowerSingletonBonus(', 'export function forcePlaceSite('],
    tests: ['src/catalogFamilyAudit.test.ts'],
  },
  'Dark Tower': {
    explanation: 'The shared singleton Tower Genesis checks for other controlled copies of Dark Tower, not the other Tower names.',
    anchors: ['const LONE_TOWER_NAMES =', 'function handleTowerSingletonBonus(', 'export function forcePlaceSite('],
    tests: ['src/catalogFamilyAudit.test.ts'],
  },
  'Open Mausoleum': {
    explanation: 'The Open Grave/Mausoleum family uses the shared optional one-mana Skeleton Genesis. Live summon identity comes from the loaded card template; the isolated test verifies dispatch/payment and does not load or certify that template.',
    anchors: ['if (/^Open (Grave|Mausoleum)$/i.test(name', 'function openGraveGenesis(', 'function spawnSkeletonAt('],
    tests: ['src/catalogFamilyAudit.test.ts'],
  },
  'Sister Stefánia': {
    explanation: 'The accent-tolerant Sister pattern is used by unitIsSilenced for other minions in the same region at all nine nearby squares, including her own square, while excluding herself and Avatars. Explicit temporary silence and direct disable states suppress the source without recursive lookups. This review does not certify continuous-source timestamp ordering between mutually conflicting sources.',
    anchors: ['export function unitIsSilenced(', 'function silenceSourceExplicitlySuppressed(', 'if (!/^Sister Stef[áa]nia$/i.test(other.name'],
    tests: ['src/catalogFamilyAudit.test.ts'],
  },
};

export function normalizeEvidenceText(value) {
  return String(value ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\\[bBsSdDwW]/g, ' ').replace(/\\(['"`])/g, '$1')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function functionName(node) {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (!ts.isFunctionLike(parent)) continue;
    if (parent.name) return parent.name.getText();
    if (ts.isVariableDeclaration(parent.parent)) return parent.parent.name.getText();
    if (ts.isPropertyAssignment(parent.parent)) return parent.parent.name.getText();
    return '(anonymous function)';
  }
  return null;
}

export function sourceEvidence(relativePath, content, { test = false } = {}) {
  // Do not count catalog definitions, preview data, decklists, or static name
  // tables as implementation evidence. A behavior reference is still only a
  // linkage lead, not a proof that the referenced card is fully implemented.
  if (!test && (/\/data\//.test(relativePath) || /preview|releasedCatalog|championship/i.test(relativePath))) return [];
  const tree = ts.createSourceFile(relativePath, content, ts.ScriptTarget.Latest, true,
    relativePath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const records = [];
  function visit(node) {
    const literal = ts.isStringLiteralLike(node) || ts.isRegularExpressionLiteral(node);
    if (literal) {
      const context = functionName(node);
      let registration = false;
      for (let parent = node.parent; parent && !registration; parent = parent.parent) {
        registration = ts.isCallExpression(parent) && /^registerSpells?$/.test(parent.expression.getText());
      }
      const behaviorPattern = ts.isRegularExpressionLiteral(node);
      if (test || context || registration || behaviorPattern) {
        const text = normalizeEvidenceText(ts.isRegularExpressionLiteral(node) ? node.text : node.text);
        if (text) records.push({ text, file: relativePath, line: tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1,
          context: context ?? (registration ? 'spell registration' : 'behavior regular expression'), literalKind: ts.isRegularExpressionLiteral(node) ? 'regular-expression' : 'string' });
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return records;
}

export function matchingEvidence(name, evidence) {
  const needle = ` ${normalizeEvidenceText(name)} `;
  const seen = new Set();
  return evidence.filter(record => {
    if (!` ${record.text} `.includes(needle)) return false;
    const key = `${record.file}:${record.line}`;
    if (seen.has(key)) return false;
    seen.add(key); return true;
  }).map(({ text: _text, ...record }) => record);
}

export function hasOnlyGenericRules(text) {
  const keyword = /^(airborne|burrowing|submerge|voidwalk|charge|lethal|stealth|immobile|ward|waterbound|lance|strikes first|(?:(?:air|earth|fire|water)(?:\s+(?:and|or)\s+(?:air|earth|fire|water))*\s+|non-ordinary\s+)?spellcaster|ranged(?:\s*\d+)?|movement\s*\+\s*\d+)(?=\s*(?:[,.;]|$))/i;
  return String(text ?? '').replace(/^UPDATED:\s*/i, '').split(/\r?\n/).every(line => {
    let remaining = line.trim();
    while (remaining) {
      const match = remaining.match(keyword);
      if (!match) break;
      remaining = remaining.slice(match[0].length).replace(/^\s*[,.;]\s*/, '').trim();
    }
    return !remaining || /^Provides\s*\([^)]*\)\s*[.]?$/i.test(remaining);
  });
}

export function makeAuditRecord(card, row, { engineEvidence, testEvidence, getSpellAbility, printedKeywordFlags,
  artworkEvidence = { listedInImagePackManifest: false, localFilePresent: null }, manualReview = null }) {
  const sourceReferences = matchingEvidence(card.name, engineEvidence);
  const testReferences = matchingEvidence(card.name, testEvidence);
  const printedKeywords = Object.entries(printedKeywordFlags(card.text)).filter(([, value]) => !!value).map(([key]) => key).sort();
  const genericPaths = [];
  if (printedKeywords.length) genericPaths.push('printed-keyword-engine');
  if (card.kind === 'Unit') genericPaths.push('minion-stat-combat-movement');
  if (card.kind === 'Site') genericPaths.push('site-placement-mana-affinity');
  if (card.provides?.length || card.providesGeneric) genericPaths.push('minion-resource-provision');
  if (card.kind === 'ArtifactCard') genericPaths.push('artifact-placement-carrying-lifecycle');
  if (card.kind === 'AuraCard') genericPaths.push('aura-placement-footprint-lifecycle');
  if (card.kind === 'Avatar') genericPaths.push('avatar-life-movement-site-action');
  const resolver = card.kind !== 'Spell' ? 'not-applicable'
    : getSpellAbility(card.spellCode) ? 'registered'
      : ['Dodge Roll', 'Valor'].includes(card.name) ? 'reaction-only' : 'missing';
  const classification = resolver === 'missing' ? 'unresolved-resolver'
    : resolver === 'registered' ? 'registered-magic-path'
      : resolver === 'reaction-only' ? 'intentional-reaction-path'
        : manualReview ? 'manually-reviewed-family-generic-path'
          : sourceReferences.length ? 'named-engine-reference'
          : genericPaths.length && !String(card.text ?? '').trim() ? 'generic-vanilla-path'
            : genericPaths.length && hasOnlyGenericRules(card.text) ? 'generic-keyword-resource-path'
            : 'needs-behavior-review';
  return {
    name: card.name, kind: card.kind, sourceType: row.type,
    rulesTextPresent: !!String(card.text ?? '').trim(),
    rulesText: card.text ?? '',
    artwork: { declared: !!card.image, reference: card.image ?? null, ...artworkEvidence, remoteFetchVerified: false },
    spellCode: card.kind === 'Spell' ? card.spellCode ?? null : null,
    magicResolver: resolver, linkageClassification: classification,
    genericPaths, printedKeywords,
    sourceReferenceCount: sourceReferences.length, sourceReferences: sourceReferences.slice(0, 20),
    testFileReferences: [...new Set(testReferences.map(ref => ref.file))].sort(),
    testLiteralReferenceCount: testReferences.length,
    manualReview,
  };
}

export function summarizeAudit(cards, rejectedRows) {
  const by = (key) => Object.fromEntries([...new Set(cards.map(card => card[key]))].sort().map(value => [value, cards.filter(card => card[key] === value).length]));
  return {
    runtimeCards: cards.length, rejectedRows: rejectedRows.length,
    byKind: by('kind'), byLinkageClassification: by('linkageClassification'), byMagicResolver: by('magicResolver'),
    cardsWithLiteralTestReferences: cards.filter(card => card.testFileReferences.length).length,
    cardsWithoutRulesText: cards.filter(card => !card.rulesTextPresent).length,
    cardsWithoutArtworkReference: cards.filter(card => !card.artwork.declared).length,
    declaredArtworkListedInImagePackManifest: cards.filter(card => card.artwork.listedInImagePackManifest).length,
    declaredLocalArtworkMissing: cards.filter(card => card.artwork.declared && card.artwork.localFilePresent === false).length,
    unresolvedMagic: cards.filter(card => card.magicResolver === 'missing').map(card => card.name),
    behaviorReviewNames: cards.filter(card => card.linkageClassification === 'needs-behavior-review').map(card => card.name),
  };
}

async function walk(directory, root) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await walk(fullPath, root));
    else if (entry.isFile()) files.push(path.relative(root, fullPath).split(path.sep).join('/'));
  }
  return files.sort();
}

export async function auditArtworkReference(root, image, imagePackPaths) {
  const unknown = { listedInImagePackManifest: false, localFilePresent: null };
  if (!image) return unknown;
  const source = String(image);
  let asset;
  try {
    const pathname = /^https?:/i.test(source) ? new URL(source).pathname : source.split(/[?#]/)[0];
    asset = decodeURIComponent(pathname).match(/(?:^|\/)(assets\/.+)$/)?.[1];
  } catch { return unknown; }
  if (!asset || asset.includes('\\') || asset.split('/').some(part => !part || part === '..' || part === '.')) return unknown;

  // A manifest match is evidence of an indexed original, not a disk or CDN probe.
  // Report it identically when the author has all originals or only the source checkout.
  if (imagePackPaths.has(`/${asset}`)) return { listedInImagePackManifest: true, localFilePresent: null };
  try {
    return { ...unknown, localFilePresent: (await stat(path.join(root, 'public', asset))).isFile() };
  } catch (error) {
    if (!['ENOENT', 'ENOTDIR'].includes(error.code)) throw error;
    return { ...unknown, localFilePresent: false };
  }
}

export async function generateCatalogAudit({ root = projectRoot, check = false } = {}) {
  const inputPath = 'public/cards.sorcery.pool.json';
  const artworkManifestPath = 'public/assets/image-pack-manifest.json';
  const outputPath = path.join(root, 'public/cards.functionality.audit.json');
  const raw = await readFile(path.join(root, inputPath), 'utf8');
  const artworkManifest = await readFile(path.join(root, artworkManifestPath), 'utf8');
  const { files: imagePackFiles } = JSON.parse(artworkManifest);
  if (!Array.isArray(imagePackFiles)) throw new Error('Artwork image-pack manifest does not contain an indexed inventory.');
  const imagePackPaths = new Set(imagePackFiles.map(entry => entry.path));
  const files = await walk(path.join(root, 'src'), root);
  const engineFiles = files.filter(file => /\.[cm]?tsx?$/.test(file) && !/\.test\./.test(file)
    && (file === 'src/App.tsx' || file === 'src/aura.helpers.ts' || /^src\/(abilities|ai)\//.test(file)));
  const testFiles = files.filter(file => /\.test\.[cm]?[jt]sx?$/.test(file));
  const contents = await Promise.all([...engineFiles, ...testFiles].map(async file => [file, await readFile(path.join(root, file), 'utf8')]));
  const sourceByFile = new Map(contents);
  const manualReviews = Object.fromEntries(Object.entries(FAMILY_REVIEWS).map(([name, review]) => {
    const paths = review.anchors.map(ref => {
      const {file,anchor}=typeof ref==='string'?{file:'src/App.tsx',anchor:ref}:ref;
      const source=sourceByFile.get(file);
      const index=source?.indexOf(anchor)??-1;
      if(index<0)throw new Error(`Manual audit anchor changed for ${name} in ${file}: ${anchor}`);
      return {file,line:source.slice(0,index).split('\n').length,anchor};
    });
    for (const test of review.tests) if (!testFiles.includes(test)) throw new Error(`Missing review regression file: ${test}`);
    return [name, { asOf: review.asOf ?? AUDIT_DATE, explanation: review.explanation, sourcePaths: paths, regressionFiles: review.tests,
      scope: 'Manually traced the specified family/generic path and linked targeted regressions; not certification of every interaction.' }];
  }));
  const engineEvidence = [], testEvidence = [], sourceHashes = {};
  for (const [file, content] of contents) {
    sourceHashes[file] = createHash('sha256').update(content).digest('hex');
    const test = testFiles.includes(file);
    (test ? testEvidence : engineEvidence).push(...sourceEvidence(file, content, { test }));
  }
  const server = await createServer({ root, configFile: false, appType: 'custom',
    server: { middlewareMode: true, watch: null, hmr: false, ws: false },
    optimizeDeps: { noDiscovery: true, include: [] } });
  let report;
  try {
    const app = await server.ssrLoadModule('/src/App.tsx');
    const spells = await server.ssrLoadModule('/src/abilities/spells.ts');
    const keywords = await server.ssrLoadModule('/src/cards/printedKeywords.ts');
    const rows = app.buildPlayablePoolRows(app.normalizePoolRows(JSON.parse(raw)));
    const cards = [], rejectedRows = [];
    for (const row of rows) {
      const card = app.mapRowToCard(row);
      if (!card) { rejectedRows.push({ name: row.name, type: row.type }); continue; }
      cards.push(makeAuditRecord(card, row, { engineEvidence, testEvidence, getSpellAbility: spells.getSpellAbility,
        printedKeywordFlags: keywords.printedKeywordFlags, artworkEvidence: await auditArtworkReference(root, card.image, imagePackPaths),
        manualReview: manualReviews[card.name] ?? null }));
    }
    cards.sort((a, b) => a.name.localeCompare(b.name, 'en') || a.kind.localeCompare(b.kind, 'en'));
    report = {
      schemaVersion: 2, asOf: AUDIT_DATE,
      purpose: 'Full merged runtime catalog data/linkage inventory, not certification of complete card behavior.',
      methodology: [
        'Load the real App module through Vite SSR; buildPlayablePoolRows(normalizePoolRows(base pool)) and mapRowToCard supply the actual runtime cards.',
        'Query the actual spell registry after App installation; Dodge Roll and Valor intentionally use the attacked-ally and completed-Defend reaction windows respectively.',
        'Find normalized card-name literals inside engine functions or spell registration, plus behavior regular-expression declarations. Static catalog/preview/decklist definitions are not counted as implementation evidence.',
        'List normalized literal name references in test files. A matching test name or fixture is a research link, not proof of successful assertions for every interaction.',
        'Record generic keyword/resource/stat/lifecycle paths separately; these do not establish support for additional printed rules.',
        'For explicitly listed manually reviewed family/generic cards, trace validated source anchors and link focused regression files; retain the per-card scope and limitations.',
        'Compare declared artwork with the checked-in image-pack inventory; check disk presence only for unlisted references under public/assets.',
      ],
      limitations: [
        'Registered resolvers and named source references are evidence of linkage, NOT proof that every printed ability, interaction, timing, geometry, AI choice, or network flow is correct.',
        'Literal matching can miss aliases, grouped name patterns, dynamic dispatch, and generic family rules; needs-behavior-review does not mean confirmed broken.',
        'No games are simulated by this inventory. Regression results and manual/browser checks must be reported separately.',
        'An indexed original does not establish local file presence or CDN availability; this audit performs no remote artwork fetches.',
        'Cards with no printed rules can legitimately use generic vanilla paths; absence of rules text is not automatically a defect.',
      ],
      inputs: { pool: inputPath, poolSha256: createHash('sha256').update(raw).digest('hex'), artworkManifest: artworkManifestPath,
        artworkManifestSha256: createHash('sha256').update(artworkManifest).digest('hex'), sourceHashes },
      summary: summarizeAudit(cards, rejectedRows), rejectedRows, cards,
    };
  } finally { await server.close(); }
  const serialized = `${JSON.stringify(report, null, 2)}\n`;
  if (check) {
    if (await readFile(outputPath, 'utf8') !== serialized) throw new Error('Catalog audit is stale; run node scripts/audit-card-catalog.mjs.');
  } else await writeFile(outputPath, serialized, 'utf8');
  return report;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const report = await generateCatalogAudit({ check: process.argv.includes('--check') });
  console.log(JSON.stringify(report.summary, null, 2));
}
