// Run against the pinned publisher API export, not the older base pool or an unversioned network response.
import {readFileSync} from 'node:fs';
if (!process.argv[2]) throw Error('Usage: node scripts/check-bureau-inventory.mjs <publisher-cards.json>');
const cards=JSON.parse(readFileSync(process.argv[2],'utf8'));
const norm=n=>n.normalize('NFKC').replace(/[’‘]/g,"'").toLowerCase().trim();
const rows=readFileSync(new URL('../docs/bureau-access-audit.tsv',import.meta.url),'utf8').trim().split(/\r?\n/).slice(1);
const inventory=new Set(rows.map(row=>norm(row.split('\t')[0])));
if(inventory.size!==rows.length)throw Error('Duplicate Bureau inventory entry.');
const hits=cards.filter(c=>/cemeter|collection|\bdead\b|\bbroken\b|\barchive[ds]?\b/i.test(c.engine.rules||''));
const missing=hits.filter(c=>!inventory.has(norm(c.name)));
if(missing.length)throw Error('Review these unclassified cards: '+missing.map(c=>c.name).join(', '));
console.log(hits.length+' wording matches accounted for across '+cards.length+' publisher entries; implicit references still require human review.');
