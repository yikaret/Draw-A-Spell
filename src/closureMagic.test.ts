import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {startGameForTest,buildPlayablePoolRows,normalizePoolRows,mapRowToCard,grantWard,wardCount,
 moveAlongBasicMovementPath,neighborsFor,prepareTrialByWaterCast,resolveWaypointPortalSecondClick,
 resolveImmediateSpell,withLiveGameProviderForTest,withModalQueueForTest,
 type Card,type Game,type Token,type Artifact} from './App';
import {runSpell} from './abilities/spells';
const rows=buildPlayablePoolRows(normalizePoolRows(JSON.parse(readFileSync(new URL('../public/cards.sorcery.pool.json',import.meta.url),'utf8'))));
const card=(name:string)=>mapRowToCard(rows.find(r=>r.name===name)!)!;
const cast=(name:string)=>card(name) as Extract<Card,{kind:'Spell'}>;
function world(){
 const av=(id:string):Extract<Card,{kind:'Avatar'}>=>({id,kind:'Avatar',name:'Sorcerer',code:'SORCERER',life:20,power:1,element:'Air'});
 const g=startGameForTest({avatars:{1:{card:av('av1')},2:{card:av('av2')}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});
 g.turn=1;g.turnNumber=5;g.phase='Main';g.viewRegion='surface';
 for(const [y,row] of g.board.entries())for(const [x,c] of row.entries())c.site={id:'site'+x+y,name:'Plain',type:'Site',controller:1,elements:['Earth'],isWater:false};
 return g;
}
function body(g:Game,name:string,x:number,y:number,p:1|2,extra:Partial<Token>={}){
 const u={id:name,kind:'Token',name,player:p,x,y,region:'surface',power:5,atk:5,def:5,element:'Earth',carrying:[],damage:0,tapped:false,...extra} as Token;
 Object.assign(u,{_srcCard:{...card('Wild Boars'),id:'physical-'+name,name}});g.board[y][x].units.push(u);return u;
}
function item(g:Game,name:string,x:number,y:number,who?:Token){
 const a:Artifact={kind:'Artifact',id:name,name,x,y,region:'surface',owner:2,player:2,carriedBy:who?.id};g.artifacts.push(a);
 if(who)who.carrying.push(a.id);else g.board[y][x].artifacts.push(a);return a;
}
function water(g:Game,x:number,y:number){Object.assign(g.board[y][x].site!,{isWater:true,elements:['Water']});}
const testSpell=(g:Game,n:string,x:number,y:number,casterId?:string)=>runSpell(g,1,cast(n),{kind:'click',x,y,casterId});
describe('final audit: site scope and draw instructions',()=>{
 it('Baptize wards the whole water site, not Avatars, enemies, or adjacent allies; a dry site is illegal',async()=>{
  const g=world(),s=body(g,'surface',1,1,1),d=body(g,'deep',1,1,1,{region:'underwater',submerge:true}),e=body(g,'enemy',1,1,2),n=body(g,'neighbor',0,1,1);
  expect(await testSpell(g,'Baptize',1,1)).toBe(false);water(g,1,1);
  expect(await testSpell(g,'Baptize',1,1)).toBe(true);
  expect([s,d,e,n,g.avatars[1]].map(wardCount)).toEqual([1,1,0,0,0]);
 });
 it('Tithe draws the actual top three Atlas cards in order and never takes the top spell',async()=>{
  const g=world(),sites=['Valley','Windmill','Wasteland','Floodplain'].map(n=>card(n) as Extract<Card,{kind:'Site'}>),spell=cast('Zap!');
  g.decks[1].atlas.push(...sites);g.decks[1].spellbook.push(spell);await runSpell(g,1,cast('Tithe'),{kind:'immediate'});
  expect(g.handAtlas[1].map(c=>c.id)).toEqual(sites.slice(0,3).map(c=>c.id));expect(g.decks[1].atlas).toEqual(sites.slice(3));expect(g.decks[1].spellbook).toEqual([spell]);
 });
 it('Vanishment gives eligible allied minions Stealth, draws one real spell, and counts neither duplicates nor marks it could not grant',async()=>{
  const g=world(),u=body(g,'Oversized',1,1,1),under=body(g,'hidden below',0,1,1,{region:'underground',burrowing:true}),opp=body(g,'opponent',1,1,2),
    barred=body(g,'barred',1,1,1);Object.assign(barred,{_permanentStealthLoss:true});g.board[1][2].units.push(u);
  const top=cast('Zap!');g.decks[1].spellbook.push(top);await runSpell(g,1,cast('Vanishment'),{kind:'immediate'});
  expect([u,under,opp,barred,g.avatars[1]].map(s=>!!(s as Token).stealth)).toEqual([true,true,false,false,false]);expect(g.handSpells[1]).toContain(top);
  expect(g.log.join(' ')).toContain('cloaks 2 allied minion(s)');
 });
});
describe('final audit: retain caster, target and physical ownership',()=>{
 it('Telekinesis lets an Avatar snatch another bearer’s item, but not a Monument, a hidden enemy item, or an out-of-region item',async()=>{
  const g=world(),av=g.avatars[1],{x,y}=av,carrier=body(g,'foe',x+1,y,2),a=item(g,'Aquamarine Core',x+1,y,carrier);
  carrier.stealth=true;expect(await testSpell(g,'Telekinesis',x+1,y,av.id)).toBe(false);carrier.stealth=false;
  const monument=item(g,'Monument',x+1,y);monument.isMonument=true;const buried=item(g,'buried',x+1,y);buried.region='underground';
  expect(await testSpell(g,'Telekinesis',x+1,y,av.id)).toBe(true);
  expect(a.carriedBy).toBe(av.id);expect(av.carrying).toEqual([a.id]);expect(carrier.carrying).toEqual([]);expect(a.owner).toBe(2);
  expect(g.artifacts.filter(t=>t.id===a.id)).toHaveLength(1);expect(av.carrying).not.toContain(buried.id);
 });
 it('Telekinesis never takes a replacement object after its declared target disappears',async()=>{
  const g=world(),av=g.avatars[1],a=item(g,'replacement',av.x,av.y);
  await runSpell(g,1,cast('Telekinesis'),{kind:'click',x:av.x,y:av.y,casterId:av.id,declaredArtifactId:'gone'});
  expect(a.carriedBy).toBeUndefined();expect(av.carrying).toEqual([]);
 });
 it('Trial by Fire is centered on the chosen non-spellcaster, burns only the selected minion and breaks hostile Ward instead of dealing damage',async()=>{
  const g=world(),actor=body(g,'ally',0,0,1),foe=body(g,'foe',1,1,2),other=body(g,'other',1,1,2),distant=body(g,'far',4,3,2);
  const burn=(t:Token)=>runSpell(g,1,cast('Trial by Fire'),{kind:'click',x:t.x,y:t.y,casterId:actor.id,declaredUnitTargets:[t.id]});
  grantWard(foe,1,g);await burn(foe);expect(wardCount(foe)).toBe(0);expect(foe.damage).toBe(0);await burn(foe);await burn(distant);
  expect([foe.damage,other.damage,distant.damage]).toEqual([3,0,0]);
 });
 it.each([false,true])('Trial by Water: an Avatar can act; the chosen minion drowns unless it already has Submerge (%s)',async swimmer=>{
  const g=world(),av=g.avatars[1],u=body(g,'victim',av.x+1,av.y,2,{submerge:swimmer});water(g,u.x,u.y);
  const pending=await prepareTrialByWaterCast(g,1,av);expect(pending).toMatchObject({kind:'pick',allyId:av.id,targetId:u.id});
  (g as any)._pendingTrialByWater={pid:1,...pending};
  await runSpell(g,1,cast('Trial by Water'),{kind:'immediate',casterId:av.id});expect(g.board.flat().some(c=>c.units.includes(u))).toBe(swimmer);
  expect(u.submerge).toBe(swimmer);if(swimmer)expect(u.region).toBe('underwater');else expect(g.cemetery[2].some(c=>c.name===u.name)).toBe(true);
 });
 it('Trial by Water cannot charge for a declaration without a legal target, or drown a replacement once its ally is gone',async()=>{
  const g=world(),spell={...cast('Trial by Water'),threshold:{},cost:1};g.handSpells[1].push(spell);
  await withLiveGameProviderForTest(()=>g,()=>withModalQueueForTest(r=>{if(r.kind!=='confirm')throw Error(r.title);r.resolve(true);},()=>resolveImmediateSpell(g,1,spell,{forcedCaster:g.avatars[1]})));
  expect(g.handSpells[1]).toContain(spell);expect(g.cemetery[1]).not.toContain(spell);
  const v=body(g,'new',0,0,2);water(g,0,0);(g as any)._pendingTrialByWater={pid:1,kind:'pick',allyId:'gone',targetId:v.id};
  await runSpell(g,1,spell,{kind:'immediate'});expect(v.region).toBe('surface');
 });
});
describe('final audit: temporary site adjacency',()=>{
 it('Waypoint Portal makes a real one-step route between physical sites for this turn only',async()=>{
  const g=world(),u=body(g,'walker',0,0,1),dest={x:4,y:3,region:'surface' as const};
  expect(neighborsFor(u,g)).not.toContainEqual(dest);
  expect(await testSpell(g,'Waypoint Portal',0,0)).toBe(true);expect(resolveWaypointPortalSecondClick(g,0,0)).toBe(false);
  expect(resolveWaypointPortalSecondClick(g,4,3)).toBe(true);expect(moveAlongBasicMovementPath(g,u,dest).reached).toBe(true);
  expect(neighborsFor(u,g)).toContainEqual({x:0,y:0,region:'surface'});
  g.turnNumber+=2;expect(neighborsFor(u,g)).not.toContainEqual({x:0,y:0,region:'surface'});
 });
 it('Waypoint Portal bypasses a physical wall without making the walker immune to ordinary entry effects',async()=>{
  const g=world(),u=body(g,'walker',1,1,1),to={x:2,y:1,region:'surface' as const};
  const ice={id:'ice',kind:'Aura' as const,name:'Wall of Ice',player:2 as const,shape:'border' as const,anchor:{x:1,y:1},borderDir:'E' as const,element:'Water' as const,cost:1,threshold:{}};
  g.auras.push(ice);expect(neighborsFor(u,g)).not.toContainEqual(to);
  await testSpell(g,'Waypoint Portal',1,1);resolveWaypointPortalSecondClick(g,2,1);
  expect(moveAlongBasicMovementPath(g,u,to).reached).toBe(true);
 });
 it('Waypoint Portal connects corresponding underwater locations and follows the selected site, never its replacement',async()=>{
  const g=world();water(g,0,0);water(g,4,3);const u=body(g,'swimmer',0,0,1,{submerge:true,region:'underwater'});
  await testSpell(g,'Waypoint Portal',0,0);resolveWaypointPortalSecondClick(g,4,3);
  expect(neighborsFor(u,g)).toContainEqual({x:4,y:3,region:'underwater'});
  [g.board[3][4].site,g.board[2][3].site]=[g.board[2][3].site,g.board[3][4].site];
  expect(neighborsFor(u,g)).toContainEqual({x:3,y:2,region:'underwater'});
  expect(neighborsFor(u,g)).not.toContainEqual({x:4,y:3,region:'underwater'});
 });
});
