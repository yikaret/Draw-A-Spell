import {describe,it,expect} from 'vitest';
import {inspectMerlinTop,invokeMephistopheles,midlandBombard,resolvePendingPlayOnCell,resolveImmediateSpell,playUnitFromHand,tapAvatarForSite,runPlacedSiteGenesisForTest,availableMana,refreshUnitArtifactPassives,damageUnit,handleUnitSummoned,killUnitDirect,mapRowToCard,normalizePoolRows,settleTriggeredWork,startGameForTest,strikeDamagePlus,unitAbilityValueNow,withModalQueueForTest,type Artifact,type Card,type Game,type PlayerId,type Token} from './App';
import {readFileSync} from 'node:fs';import {runSpell} from './abilities/spells';
const av=(id:string):Extract<Card,{kind:'Avatar'}>=>({id,kind:'Avatar',name:'Sorcerer',code:'SORCERER',element:'Earth',power:1,life:20});
function board(){const g=startGameForTest({avatars:{1:{card:av('a')},2:{card:av('b')}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});g.phase='Main';g.turn=1;g.turnNumber=3;g.firstTurnSiteLock={1:false,2:false};
 for(const [y,row] of g.board.entries())for(const [x,c] of row.entries())c.site={id:`s${x}:${y}`,type:'Site',name:'Plain',controller:1,isWater:false,elements:['Earth']};return g;}
const card=(name:string,plus:Partial<Extract<Card,{kind:'Unit'}>>={}):Extract<Card,{kind:'Unit'}>=>({name,id:name,kind:'Unit',element:'Earth',power:12,cost:1,threshold:{},spellcaster:false,...plus});
function unit(g:Game,name:string,x=1,y=1,plus:Partial<Token>={}){const c=card(name),t={...c,_srcCard:c,id:'u-'+name,name,x,y,region:'surface',kind:'Token',player:1,damage:0,carrying:[],tapped:false,summonedThisTurn:false,...plus} as Token;g.board[y][x].units.push(t);return t;}
const spell=(name:string):Extract<Card,{kind:'Spell'}>=>({name,id:name,kind:'Spell',cost:1,threshold:{},element:'Fire'});
const here=(g:Game,t:Token)=>g.board.flat().some(c=>c.units.some(u=>u.id===t.id));
function gear(g:Game,b:Token,name:string,owner:PlayerId=b.player){const a:Artifact={id:'art-'+name,kind:'Artifact',name,player:b.player,owner,x:b.x,y:b.y,region:b.region,carriedBy:b.id};g.artifacts.push(a);b.carrying.push(a.id);return a;}
const gen=(g:Game,t:Token)=>settleTriggeredWork(g,()=>handleUnitSummoned(g,t.player,t,(t as any)._srcCard));
const rows=normalizePoolRows(JSON.parse(readFileSync(new URL('../public/cards.sorcery.pool.json',import.meta.url),'utf8')));
function printed(g:Game,name:string,pid:PlayerId,x=1,y=1){
 const c=mapRowToCard(rows.find(r=>r.name===name)!);if(c?.kind!=='Unit')throw Error(name);
 const t=unit(g,name,x,y,{...c,id:pid+'-'+name,kind:'Token',player:pid});(t as any)._srcCard=c;return t;
}
const site=(id:string):Extract<Card,{kind:'Site'}>=>({kind:'Site',name:'Steppe',id,elements:['Earth']});
const cast=(g:Game,c:Extract<Card,{kind:'Unit'}>,x:number,y:number)=>{g.handSpells[1].push(c);(g as any)._pendingUnitMode={pid:1,cardId:c.id};return playUnitFromHand(g,1,x,y,'surface');};
describe('Phase 7 | choosing a caster, declaring sites, and transformation',()=>{
 it('Merlin can privately inspect while tapped in Start without taking the card, paying, or logging its identity',async()=>{
  const g=board(),u=printed(g,'Merlin',1);u.tapped=true;g.phase='Start';g.decks[1].spellbook=[spell('private name')];
  await withModalQueueForTest(q=>{expect(q.pid).toBe(1);if(q.kind==='confirm')q.resolve(true);},()=>inspectMerlinTop(g,1,u.id));
  expect(g.decks[1].spellbook[0].name).toBe('private name');expect(g.handSpells[1]).toEqual([]);expect(g.log.join(' ')).not.toContain('private name');expect(u.tapped).toBe(true);
 });
 it('Merlin casts the physical top Magic with himself; no draw or free card in hand; a changed top is not replaced',async()=>{
  const g=board(),u=printed(g,'Merlin',1),victim=unit(g,'victim',1,1);u.tapped=true;
  const c=spell('Minor Explosion');g.decks[1].spellbook=[c,spell('other')];
  await withModalQueueForTest(q=>{if(q.kind==='confirm')q.resolve(true);},()=>inspectMerlinTop(g,1,u.id));expect((g as any)._pendingPlay).toMatchObject({cardId:c.id,forcedCasterId:u.id,external:'merlin'});
  await withModalQueueForTest(q=>{if(q.kind==='confirm')q.resolve(true);},()=>resolvePendingPlayOnCell(g,1,1));
  expect(victim.damage).toBe(3);expect(g.cemetery[1].map(c=>c.id)).toContain(c.id);expect(g.handSpells[1]).toEqual([]);expect(g.decks[1].spellbook[0].name).toBe('other');
  g.decks[1].spellbook.unshift(c);await withModalQueueForTest(q=>{g.decks[1].spellbook.reverse();if(q.kind==='confirm')q.resolve(true);},()=>inspectMerlinTop(g,1,u.id));expect((g as any)._pendingPlay).toBeFalsy();
 });
 it('the Staff counts only its bearer’s Magic while carried, not an earlier cast or another spellcaster’s cast',async()=>{
  const g=board(),u=printed(g,'Merlin',1),v=unit(g,'other',1,1,{spellcaster:true});g.spellsCastThisTurn[1]=['Fire','Air'];
  const b=strikeDamagePlus(g,u),a=gear(g,u,"Merlin's Staff");refreshUnitArtifactPassives(g,u);expect(strikeDamagePlus(g,u)).toBe(b);
  for(const [i,caster] of [v,u].entries()){const c={...spell('Minor Explosion'),id:'cast'+i};g.handSpells[1]=[c];(g as any)._pendingPlay={pid:1,cardId:c.id,forcedCasterId:caster.id};await withModalQueueForTest(q=>{if(q.kind==='confirm')q.resolve(true);},()=>resolvePendingPlayOnCell(g,2,1));}
  expect(strikeDamagePlus(g,u)).toBe(b+1);a.carriedBy=v.id;expect(strikeDamagePlus(g,u)).toBe(b);g.turnNumber++;a.carriedBy=u.id;expect(strikeDamagePlus(g,u)).toBe(b);
 });
 it('a threshold-active Tower, not another caster, receives its next-Magic discount exactly once',async()=>{
  const g=board();for(const c of g.board.flat())c.site!.elements=['Air'];const s=g.board[1][1].site!;s.name="Merlin's Tower";
  runPlacedSiteGenesisForTest(g,1,1,1,{kind:'Site',name:s.name,id:s.id,elements:['Air'],text:'(A)(A)(A) – Genesis → This turn, gains Spellcaster and its next magic costs (3) less.'});
  const mana=availableMana(g,1);for(const [i,expected] of [4,5,9].entries()){const c={...spell('Minor Explosion'),cost:4,id:'m'+i};g.handSpells[1]=[c];(g as any)._pendingPlay={pid:1,cardId:c.id,forcedCasterId:i?s.id+':SPELLCASTER':g.avatars[1].id};
    await withModalQueueForTest(q=>{if(q.kind==='confirm')q.resolve(true);},()=>resolvePendingPlayOnCell(g,2,2));expect(availableMana(g,1)).toBe(mana-expected);}
 });
 it('a paid Mimic banishes an older foreign artifact at its actual site and may act immediately',async()=>{
  const g=board(),c=card('Mimic',{cost:0});const a:Artifact={id:'a',name:'Lance',kind:'Artifact',player:null,owner:2,x:3,y:1,region:'surface'};g.artifacts.push(a);g.board[1][3].artifacts.push(a);g.board[1][3].site!.controller=2;
  await withModalQueueForTest(q=>{if(q.kind==='confirm')q.resolve(true);},()=>cast(g,c,3,1));
  expect(g.board[1][3].units.find(u=>u.name==='Mimic')).toMatchObject({player:1,summonedThisTurn:false});expect(g.cemetery[2]).toHaveLength(0);expect(g.banished[2].map(c=>c.name)).toContain('Lance');
 });
 it('casting Mephistopheles replaces and banishes the Avatar without changing life; a summoned minion form has its own ability',async()=>{
  const g=board(),v=g.avatars[1],original=v.name;v.life=8;await cast(g,card('Mephistopheles',{cost:0,subTypes:['Demon'],rarity:'Unique'}),v.x,v.y);
  expect(v).toMatchObject({name:'Mephistopheles',life:8,rarity:'Unique'});expect(g.banished[1].map(c=>c.name)).toContain(original);tapAvatarForSite(g,1);expect(v.tapped).toBe(false);
  const u=unit(g,'Mephistopheles'),evil=card('Test demon',{subTypes:['Demon']});g.handSpells[1]=[evil];g.board[1][2].site!.controller=2;
  expect(await withModalQueueForTest(q=>{if(q.kind==='single')q.resolve(q.options.some(o=>o.value===evil.id)?evil.id:'2,1');},()=>invokeMephistopheles(g,1,u.id))).toBe(true);
  expect(g.board[1][2].units.find(t=>t.name===evil.name)?.player).toBe(1);expect(await invokeMephistopheles(g,1,u.id)).toBe(false);
 });
 it('Midland Army can bombard its own location without striking below ground; Deathrite includes its own site',async()=>{
  const g=board(),a=unit(g,'Midland Army'),above=unit(g,'above'),below=unit(g,'below',1,1,{region:'underground'});expect(midlandBombard(g,1,a.id,4,3)).toBe(false);expect(midlandBombard(g,1,a.id,1,1)).toBe(true);expect([above.damage,below.damage]).toEqual([4,0]);
  killUnitDirect(g,a);expect(g.board.flat().flatMap(c=>c.units).filter(u=>u.name==='Foot Soldier')).toHaveLength(5);
 });
 it('Meteor Shower completes three distinct non-bordering declarations before summing printed damage; diagonals are legal and subsurface is safe',async()=>{
  const g=board(),a=unit(g,'A',1,1,{power:30}),b=unit(g,'B',2,2,{power:30}),c=unit(g,'C',4,1),sub=unit(g,'buried',1,1,{region:'underground'});
  let n=0;await withModalQueueForTest(q=>{if(q.kind!=='single')throw Error(q.title);expect(a.damage).toBe(0);expect(q.options.map(o=>o.value)).not.toContain('s2:1');q.resolve(++n===1?'s2:2':'s4:1');},()=>runSpell(g,1,spell('Meteor Shower'),{kind:'click',x:1,y:1,casterId:g.avatars[1].id}));
  expect([n,a.damage,b.damage,c.damage,sub.damage]).toEqual([2,7,7,3,0]);
 });
 it('Minor Explosion measures actual steps, not a diagonal square radius; Midnight Rogue enters with Ranged and Stealth',async()=>{
  const g=board(),m=printed(g,'Midnight Rogue',1,0,0);await gen(g,m);expect(m.ranged).toBeTruthy();expect(m.stealth).toBe(true);
  const t=unit(g,'too far',2,2);expect(await runSpell(g,1,spell('Minor Explosion'),{kind:'click',x:2,y:2,casterId:m.id,targetRegion:'surface'})).toBe(false);expect(t.damage).toBe(0);
 });
});
