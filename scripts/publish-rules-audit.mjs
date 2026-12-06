// Pages builds publish the same reviewed documents stored with the release.
import {copyFile, mkdir} from 'node:fs/promises';
const dest=new URL('../dist/rules-audit/',import.meta.url);
await mkdir(dest,{recursive:true});
for(const [source,name] of [
 ['pdf/drawaspell-card-audit-final.pdf','card-rules-audit.pdf'],
 ['card-audit/final-ledger.tsv','card-evidence.tsv'],
 ['card-audit/closure-by-mechanic.tsv','closure-by-mechanic.tsv'],
]){
 await copyFile(new URL('../output/'+source,import.meta.url),new URL(name,dest));
}
