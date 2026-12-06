import { describe, expect, it } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { auditArtworkReference, hasOnlyGenericRules, makeAuditRecord, matchingEvidence, normalizeEvidenceText, sourceEvidence, summarizeAudit } from './audit-card-catalog.mjs';

describe('honest reproducible catalog linkage audit', () => {
  it('normalizes accents, punctuation and regex boundaries without counting static preview definitions', () => {
    expect(normalizeEvidenceText('Sjaelstrøm')).toBe('sjaelstr m');
    const content = `const preview = { name: 'Arctic Fox' }; function active(u) { return /^Arctic Fox$/i.test(u.name); }`;
    const refs = sourceEvidence('src/App.tsx', content);
    expect(matchingEvidence('Arctic Fox', refs)).toHaveLength(1);
    expect(matchingEvidence('Arctic Fox', refs)[0].context).toBe('active');
    expect(sourceEvidence('src/data/newCards.preview.json', content)).toEqual([]);
  });
  it('records spell registration but does not label it fully tested', () => {
    const entry = makeAuditRecord({ name: 'Browse', kind: 'Spell', spellCode: 'BROWSE', text: 'Draw cards.' }, { type: 'Magic' },
      { engineEvidence: [], testEvidence: [], getSpellAbility: () => ({}), printedKeywordFlags: () => ({}) });
    expect(entry.magicResolver).toBe('registered'); expect(entry.linkageClassification).toBe('registered-magic-path');
    expect(entry.testFileReferences).toEqual([]); expect(entry.artwork.declared).toBe(false);
  });
  it('reports indexed originals consistently with or without the full art checkout while inspecting unlisted files', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'drawaspell-audit-art-'));
    const indexed = new Set(['/assets/Images/card art.png']);
    const reference = 'https://cdn.example.test/assets/Images/card%20art.png?version=1';
    const options = { engineEvidence: [], testEvidence: [], getSpellAbility: () => undefined, printedKeywordFlags: () => ({}) };
    const record = async image => makeAuditRecord({ name: image, kind: 'Unit', image }, { type: 'Minion' }, {
      ...options, artworkEvidence: await auditArtworkReference(root, image, indexed),
    });
    try {
      const sparse = await record(reference);
      const assetDir = path.join(root, 'public', 'assets');
      await mkdir(path.join(assetDir, 'Images'), { recursive: true });
      await writeFile(path.join(assetDir, 'Images', 'card art.png'), 'full checkout artwork');
      await writeFile(path.join(assetDir, 'ui.png'), 'bundled artwork');
      expect(await record(reference)).toEqual(sparse);
      expect(sparse.artwork).toMatchObject({ listedInImagePackManifest: true, localFilePresent: null, remoteFetchVerified: false });
      const local = await record('/assets/ui.png');
      expect(local.artwork).toMatchObject({ listedInImagePackManifest: false, localFilePresent: true });
      const missing = await record('/assets/Images/unlisted.png');
      expect(missing.artwork).toMatchObject({ listedInImagePackManifest: false, localFilePresent: false });
      expect(summarizeAudit([sparse, local, missing], [])).toMatchObject({
        declaredArtworkListedInImagePackManifest: 1, declaredLocalArtworkMissing: 1,
      });
    } finally { await rm(root, { recursive: true, force: true }); }
  });
  it('distinguishes the intentional Dodge Roll reaction from a missing Magic resolver', () => {
    const options = { engineEvidence: [], testEvidence: [], getSpellAbility: () => undefined, printedKeywordFlags: () => ({}) };
    const dodge = makeAuditRecord({ name: 'Dodge Roll', kind: 'Spell' }, { type: 'Magic' }, options);
    const missing = makeAuditRecord({ name: 'Missing Magic', kind: 'Spell' }, { type: 'Magic' }, options);
    expect(dodge.magicResolver).toBe('reaction-only'); expect(missing.magicResolver).toBe('missing');
    expect(summarizeAudit([dodge, missing], []).unresolvedMagic).toEqual(['Missing Magic']);
  });
  it('does not treat generic combat or a keyword as complete support for additional rules', () => {
    const options = { engineEvidence: [], testEvidence: [], getSpellAbility: () => undefined, printedKeywordFlags: () => ({ airborne: true }) };
    const entry = makeAuditRecord({ name: 'Unknown Flyer', kind: 'Unit', text: 'Airborne\nDo a special thing.' }, { type: 'Minion' }, options);
    expect(entry.genericPaths).toContain('printed-keyword-engine'); expect(entry.linkageClassification).toBe('needs-behavior-review');
    const vanilla = makeAuditRecord({ name: 'Vanilla', kind: 'Unit' }, { type: 'Minion' }, { ...options, printedKeywordFlags: () => ({}) });
    expect(vanilla.linkageClassification).toBe('generic-vanilla-path');
    expect(hasOnlyGenericRules('Airborne, Movement +1\nProvides (A)')).toBe(true);
    expect(hasOnlyGenericRules('Your other allies gain Airborne.')).toBe(false);
    const generic = makeAuditRecord({ name: 'Plain Flyer', kind: 'Unit', text: 'Airborne' }, { type: 'Minion' }, options);
    expect(generic.linkageClassification).toBe('generic-keyword-resource-path');
    const manual = makeAuditRecord({ name: 'Grouped Card', kind: 'Unit', text: 'Special family ability.' }, { type: 'Minion' },
      { ...options, manualReview: { scope: 'Traced family path only.' } });
    expect(manual.linkageClassification).toBe('manually-reviewed-family-generic-path');
    expect(manual.manualReview.scope).toBe('Traced family path only.');
  });
});
