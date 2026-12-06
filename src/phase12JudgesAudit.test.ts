import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {buildPlayablePoolRows,normalizePoolRows,mapRowToCard,enforceYogVoidRequirement,unitOccupiesRegionsSafely,unitIsSilenced,unitAbilityValueNow,handleUnitSummoned,collectSiteSnapshots,observeVindictiveSites,startGameForTest,settleTriggeredWork,withModalQueueForTest,withLiveGameProviderForTest,moveUnitTo,damageUnit,type Game,type Card,type Token,type Site} from './App';
import {runSpell} from './abilities/spells';
import {resolveUnitEntryKeywordAbilities,strikeDamagePlus,effectiveRanged,resolveWhirlingBladesClick,resolvePhysicalWildfires,processYearOfTheBlazeAtTurnStart,flyVesperSwarm,flyFromWutheringHeights,eruptVesuvius,sacrificeWillingTribute,enforceUnitRegionSurvival,availableMana,beginCastFromHand,resolvePendingPlayOnCell} from './App';
import {trackAuraSourceCard} from './aura.helpers';
import {whiteHartBlocksAttacksAt,enforceTvinnaxForUnit} from './App';
import {restoreEnchantressAnimatedAuras,returnUnitToOwnerHand} from './App';
import {getAvatarAbility} from './abilities/avatars';
import {raidWithVikings,processWarpSpasmAtEndOfTurn,windSylphAfterSpell,onArtifactConjured,unitCanCastElement,maybeHandleWitherwingRescues,applyHoundsAuraForAll} from './App';
import {canSummonHere,neighborsFor,unitArrayAtRegion,shootCustomProjectile,modifiedCostFor,handleCardPlayed,moveAlongBasicMovementPath,processVatnDraconisAtEndOfTurn,processUnlandAnglerAtTurnStart,processUndertakerEngineAtEndOfTurn,beginTurnForTest,applyAtlanteanFateEffect,isSiteWater,type Artifact} from './App';
const rows=buildPlayablePoolRows(normalizePoolRows(JSON.parse(readFileSync(new URL('../public/cards.sorcery.pool.json',import.meta.url),'utf8'))));
const card=(name:string)=>mapRowToCard(rows.find(r=>r.name===name)!)!;
function world(){
 const av=(id:string):Extract<Card,{kind:'Avatar'}>=>({id,kind:'Avatar',name:'Sorcerer',element:'Air',power:1,life:20,code:'SORCERER'});
 const g=startGameForTest({avatars:{1:{card:av('a')},2:{card:av('b')}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});
 g.turn=1;g.turnNumber=3;g.phase='Main';for(const [y,row] of g.board.entries())for(const [x,c]of row.entries())c.site={id:'site'+x+y,type:'Site',name:'Plain',controller:1,isWater:false,elements:[]};return g;
}
function body(g:Game,name:string,x=1,y=1,pid:1|2=1,extra:Partial<Token>={}){
 const c=rows.some(r=>r.name===name)?card(name) as Extract<Card,{kind:'Unit'}>:{kind:'Unit' as const,id:'card-'+name,name,element:'Earth' as const,power:3,threshold:{},cost:1,spellcaster:false,subTypes:['Mortal']};
 const u={...c,id:'u'+name,kind:'Token',region:'surface',player:pid,x,y,tapped:false,carrying:[],...extra,_srcCard:c} as Token;g.board[y][x].units.push(u);return {u,c};
}
type Req=Parameters<Parameters<typeof withModalQueueForTest>[0]>[0];
function relic(g:Game,name:string,x:number,y:number,carrier?:Game['avatars'][1],pid:1|2=1){
 const c:Card={kind:'ArtifactCard',name,id:'real-'+name,cost:2};
 const a:Artifact={kind:'Artifact',id:name,name,x,y,region:'surface',player:pid,owner:pid,carriedBy:carrier?.id};
 Object.assign(a,{_srcCard:c,_cardOwnerPid:pid});if(carrier)carrier.carrying.push(a.id);g.artifacts.push(a);g.board[y][x].artifacts.push(a);return a;
}
const spell=(g:Game,name:string,at?:{x:number;y:number;targetRegion?:'surface'|'underground'|'void'})=>runSpell(g,1,{name},at?{kind:'click',...at}:{kind:'immediate'});
const opt=(r:Req,v:string|number)=>{if(r.kind!=='single')throw Error(r.title);expect(r.options.map(o=>o.value)).toContain(v);r.resolve(v);};
async function run(g:Game,action:()=>unknown,choose:(r:Req)=>void=()=>{throw Error('unexpected choice');}){
 await withLiveGameProviderForTest(()=>g,()=>withModalQueueForTest(choose,async()=>{await settleTriggeredWork(g,action);}));
}
describe('phase 12: persistent effects and attribution',()=>{
 it.each([false,true])('Wildfire remembers an animated detour on restoration; animated end-step movement: %s',async automatic=>{
  const g=world();for(const [y,row]of g.board.entries())for(const [x,c]of row.entries())if(y!==1||x>2)c.site=null;
  const original=card('Wildfire'),f:Game['auras'][number]={id:'fire',kind:'Aura',name:'Wildfire',element:'Fire',cost:4,threshold:{},shape:'single',player:1,anchor:{x:0,y:1}};
  g.auras.push(f);trackAuraSourceCard(g,f,1,original);
  await run(g,()=>resolvePhysicalWildfires(g));expect(f.anchor.x).toBe(1);
  await run(g,()=>getAvatarAbility('Enchantress')!.beforeCardResolve!({state:g,pid:1},card('Zap!')),r=>{if(r.kind!=='confirm')throw Error(r.title);r.resolve(true);});
  const token=g.board[1][1].units.find((u):u is Token=>u.kind==='Token'&&u.name==='Wildfire')!;expect(g.auras).toHaveLength(0);
  if(automatic){await run(g,()=>resolvePhysicalWildfires(g));expect(token.damage).toBe(3);}else expect(moveUnitTo(g,token,2,1,'surface')).toBe(true);
  expect(token.x).toBe(2);expect(moveUnitTo(g,token,1,1,'surface')).toBe(true);
  g.turnNumber+=2;restoreEnchantressAnimatedAuras(g,1);expect(g.auras[0]).toMatchObject({id:'fire',anchor:{x:1,y:1}});
  await run(g,()=>resolvePhysicalWildfires(g));expect(g.auras).toHaveLength(0);expect(g.cemetery[1].filter(c=>c.id===original.id)).toHaveLength(1);
 });
 it('an animated Wildfire returning to hand is its real clean Aura card, not a fabricated minion carrying the previous journey',async()=>{
  const g=world(),original=card('Wildfire'),f:Game['auras'][number]={id:'f',kind:'Aura',name:'Wildfire',element:'Fire',threshold:{},cost:4,shape:'single',player:1,anchor:{x:1,y:1}};g.auras.push(f);trackAuraSourceCard(g,f,1,original);
  await run(g,()=>getAvatarAbility('Enchantress')!.beforeCardResolve!({state:g,pid:1},card('Zap!')),r=>{if(r.kind!=='confirm')throw Error(r.title);r.resolve(true);});
  const t=g.board[1][1].units.find((u):u is Token=>u.kind==='Token'&&u.name==='Wildfire')!;
  expect(moveUnitTo(g,t,2,1,'surface')).toBe(true);expect(returnUnitToOwnerHand(g,t,undefined,true)).toBe(true);
  expect(g.handSpells[1].find(c=>c.id===original.id)).toEqual(original);expect(g.cemetery[1]).toHaveLength(0);
 });
 it('White Hart protects other nearby minions and locations, never Avatars; two Harts protect one another until one is suppressed',()=>{
  const g=world(),a=body(g,'White Hart').u,other=body(g,'protected',1,1,2).u,blocks=(u?:typeof other|Game['avatars'][1])=>whiteHartBlocksAttacksAt(g,1,1,'surface',u);
  expect([blocks(),blocks(a),blocks(other),blocks(g.avatars[1])]).toEqual([true,false,true,false]);
  const b=body(g,'White Hart',2,1,2).u;b.id+='-second';expect(blocks(a)).toBe(true);
  (g as any)._tempSilencedUnits={[b.id]:g.turnNumber};expect(blocks(a)).toBe(false);
  expect(whiteHartBlocksAttacksAt(g,1,1,'underground',other)).toBe(false);
 });
 it('Tvinnax asks for the compulsory attack destination; revalidates against Silence during selection instead of auto-attacking',async()=>{
  const g=world(),u=body(g,'Tvinnax Berserker').u;body(g,'foe1',0,1,2);body(g,'foe2',2,1,2);let choices=0;
  await run(g,()=>enforceTvinnaxForUnit(g,1,u.id),r=>{choices++;expect(r.title).toBe('Tvinnax Berserker');(g as any)._tempSilencedUnits={[u.id]:g.turnNumber};opt(r,'2,1:surface');});
  expect([choices,u.tapped,u.x]).toEqual([1,false,1]);await run(g,()=>enforceTvinnaxForUnit(g,1,u.id));
 });
 it('Yourke prevents the ranged strike itself, even without an intrinsic range on its source; Silence removes that prevention',()=>{
  const g=world(),u=body(g,'Yourke Crossbowmen').u,s=body(g,'shooter',1,2,2).u;
  damageUnit(g,u,1,{sourceUnit:s,isRangedStrike:true});expect(u.damage??0).toBe(0);
  (g as any)._tempSilencedUnits={[u.id]:g.turnNumber};damageUnit(g,u,1,{sourceUnit:s,isRangedStrike:true});expect(u.damage).toBe(1);
 });
 it('Yog actually occupies all existing levels and voids without gaining four unrelated keywords',async()=>{
  const g=world();for(const c of g.board[0])c.site=null;g.board[1][0].site!.elements=['Water'];
  const {u,c}=body(g,'Yog-Sothoth');await run(g,()=>handleUnitSummoned(g,1,u,c));
  expect((u as any)._multiTileLocations).toHaveLength(35);expect((u as any)._multiTileLocations).toContainEqual({x:0,y:1,region:'underwater'});
  expect(g.board.flat().every(cell=>cell.units.filter(t=>t.id===u.id).length===1)).toBe(true);
  expect(unitOccupiesRegionsSafely(g,u)).toBe(true);for(const k of ['burrowing','submerge','voidwalk','airborne'] as const)expect(unitAbilityValueNow(g,u,k)).toBe(0);
  expect(moveUnitTo(g,u,2,1,'surface')).toBe(false);
 });
 it('Rubble is not a void; The Void counts; a stolen Yog goes once to its physical owner when the fifth void disappears',()=>{
  const g=world();g.board[0].slice(0,4).forEach(c=>c.site=null);const special=g.board[0][4].site!;special.name='The Void';
  const {u,c}=body(g,'Yog-Sothoth',1,1,2);Object.assign(u,{_ownerPid:1});enforceYogVoidRequirement(g);expect(g.board[1][1].units).toContain(u);
  special.name='Rubble';special.rubble=true;enforceYogVoidRequirement(g);expect(g.board.flat().every(cell=>!cell.units.includes(u))).toBe(true);
  expect(g.banished[1].filter(x=>x.id===c.id)).toHaveLength(1);expect(g.banished[2]).toHaveLength(0);
 });
 it('Silence anywhere reaches Yog: the characteristic still occupies the board, but its now-unsafe void location banishes it',()=>{
  const g=world();g.board[0].forEach(c=>c.site=null);const {u}=body(g,'Yog-Sothoth',0,1);
  enforceYogVoidRequirement(g);g.auras.push({kind:'Aura',id:'silence',name:'Silence',player:2,element:'Air',threshold:{},cost:3,anchor:{x:3,y:2},shape:'2x2',effect:{silence:true}});
  expect(unitIsSilenced(g,u)).toBe(true);expect((u as any)._multiTileLocations.length).toBe(35);
  enforceYogVoidRequirement(g);expect(g.board.flat().every(c=>!c.units.includes(u))).toBe(true);expect(g.banished[1].map(c=>c.name)).toContain('Yog-Sothoth');
 });
 it('charges per pre-change Nation and per site, not per changed field, to the actual controller even off-turn',()=>{
  const g=world();g.board[1][0].site!.name='Vindictive Nation';g.board[1][2].site!.name='Vindictive Nation';const site=g.board[1][1].site!;
  expect(collectSiteSnapshots(g).get(site.id)?.vindictiveSources).toBe(2);
  const end=observeVindictiveSites(g,2)!;Object.assign(site,{isWater:true,elements:['Water'],floodedByPid:2});end();
  expect([g.avatars[1].life,g.avatars[2].life]).toEqual([20,18]);const nested=observeVindictiveSites(g,2)!;const own=observeVindictiveSites(g,1)!;site.elements=['Water','Earth'];own();nested();expect(g.avatars[2].life).toBe(18);
 });
 it('uses protection before movement, charges a destroyed Nation itself and not an unrelated site that moves into its range',()=>{
  const g=world(),nation=g.board[1][0].site!,near=g.board[1][1],far=g.board[1][3];nation.name='Vindictive Nation';
  const end=observeVindictiveSites(g,2)!;[near.site,far.site]=[far.site,near.site];end();expect(g.avatars[2].life).toBe(17);
  const blast=observeVindictiveSites(g,2)!;g.board[1][0].site={id:'new',type:'Site',name:'Rubble',rubble:true,controller:null,isWater:false,elements:[]};blast();expect(g.avatars[2].life).toBe(10);
 });
 it('Atlantean Fate changes terrain and text with one effect; an active Nation loses only one life for each protected site affected',()=>{
   const g=world();const site=g.board[1][1].site!;site.name='Vindictive Nation';site.elements=['Earth'];
   for(const row of g.board)for(const c of row)if(c.site!==site)c.site!.controller=2;
   const finish=observeVindictiveSites(g,2)!;g.auras.push({id:'fate',kind:'Aura',name:'Atlantean Fate',player:2,element:'Water',threshold:{},cost:3,anchor:{x:1,y:1},shape:'2x2'});applyAtlanteanFateEffect(g);finish();
   expect(isSiteWater(g,site,1,1)).toBe(true);expect(g.avatars[2].life).toBe(19);
 });
 it('The Void: opposing Voidwalker can cast there, cross from its buried location to adjacent surface; normal forced arrivals are banished',()=>{
   const g=world(),s=g.board[1][1].site!;s.name='The Void';s.controller=2;
   const {u:h,c}=body(g,'Hounds of Ondaros',1,1,1,{region:'underground'});const plain=body(g,'ordinary',0,1);
   expect(canSummonHere(g,1,1,1,'surface',c,{casting:true})).toBe(true);expect(canSummonHere(g,1,1,1,'surface',plain.c,{casting:true})).toBe(false);
   expect(neighborsFor(h,g,{maxSteps:1})).toContainEqual({x:2,y:1,region:'surface'});expect(unitArrayAtRegion(g,1,1,'void')).toContain(h);
   expect(moveUnitTo(g,plain.u,1,1,'surface',{sourceMagic:true})).toBe(true);expect(g.banished[1].map(c=>c.id)).toContain(plain.c.id);
 });
 it('The Void: a surface Avatar can Zap the other physical level sharing void and fire a projectile into a neighboring empty square',async()=>{
   const g=world(),av=g.avatars[1],x=av.x,y=av.y;g.board[y][x].site!.name='The Void';
   const {u}=body(g,'Hounds of Ondaros',x,y,2,{region:'underground',power:5});await run(g,()=>spell(g,'Zap!',{x,y,targetRegion:'underground'}));
   expect(u.damage).toBe(1);g.board[y][x-1].site=null;const v=body(g,'void recipient',x-1,y,2,{region:'void',voidwalk:true,power:6}).u;
   await run(g,()=>shootCustomProjectile(g,av,'W',2,'Test shot',{sourcePlayer:1,sourceUnit:av,startingCellTarget:()=>false}));expect(v.damage).toBe(2);
 });
 it('Twist pays X while cast, sets life without healing away Death’s Door, and the Throne sees that X even after the totals change',async()=>{
   const g=world(),a=g.avatars[1],b=g.avatars[2],c=card('Twist of Fate');a.life=0;a.deathsDoor=true;b.life=4;
   expect(modifiedCostFor(g,1,c,0)).toBe(4);const th=relic(g,'The Immortal Throne',1,1);Object.assign(th,{_immortalLevel:4});g.decks[1].spellbook=[card('Zap!')];
   await run(g,async()=>{expect(await runSpell(g,1,c,{kind:'immediate'})).toBe(true);handleCardPlayed(g,1,c);},r=>{if(r.kind==='alert')r.resolve();else opt(r,0);});
   expect([a.life,b.life,a.deathsDoor,b.deathsDoor]).toEqual([0,0,true,true]);expect((th as any)._immortalLevel).toBe(5);
 });
 it('Unravel destroys all artifacts and only Undead minions at a single legal location; it neither banishes nor hits below',async()=>{
   const g=world(),av=g.avatars[1],{x,y}=av,skeleton=body(g,'skeleton',x,y,2,{subTypes:['Undead']}).c, demon=body(g,'demon',x,y,2,{subTypes:['Demon']}).u;
   const below=body(g,'below',x,y,2,{subTypes:['Undead'],region:'underground',burrowing:true}).u,a=relic(g,'carried',x,y,av);
   await run(g,()=>spell(g,'Unravel',{x,y,targetRegion:'surface'}));
   expect(g.board[y][x].units).toEqual(expect.arrayContaining([demon,below]));expect(g.cemetery[2].map(c=>c.id)).toContain(skeleton.id);expect(g.banished[2]).toHaveLength(0);expect(g.artifacts).not.toContain(a);expect(g.cemetery[1].map(c=>c.name)).toContain('carried');
   expect(await spell(g,'Unravel',{x:0,y:0})).toBe(false);
 });
 it('Upwelling returns enemy-owned carried artifacts and buried occupants of the targeted site exactly once (no counterfeit cemetery cards)',async()=>{
   const g=world(),av=g.avatars[1],{x,y}=av,a=relic(g,'stolen',x,y,av,2);const {u,c}=body(g,'buried',x,y,1,{region:'underground',burrowing:true});Object.assign(u,{_ownerPid:2});
   await run(g,()=>spell(g,'Upwelling',{x,y}));expect(g.handSpells[2].map(c=>c.id)).toEqual(expect.arrayContaining([c.id,'real-stolen']));expect(g.cemetery[2]).toHaveLength(0);expect(g.artifacts).not.toContain(a);expect(av.carrying).not.toContain(a.id);
 });
 it.each(['Wrath of the Sea','Vatn Draconis'])('%s submerges carried relics independently even when the bearer is an Avatar',async name=>{
   const g=world(),av=g.avatars[1],{x,y}=av;g.board[y][x].site!.isWater=true;g.board[y][x].site!.elements=['Water'];const a=relic(g,'relic',x,y,av);
   const {u}=body(g,'Vatn Draconis',x,y);await run(g,()=>name==='Wrath of the Sea'?spell(g,name):processVatnDraconisAtEndOfTurn(g,1),r=>{if(r.kind!=='confirm')throw Error(r.title);r.resolve(true);});
   expect(a.region).toBe('underwater');expect(a.carriedBy).toBeFalsy();expect(u.region).toBe('underwater');expect(av.region).toBe('surface');
   if(name==='Wrath of the Sea'){expect(isSiteWater(g,g.board[y][x-1].site!,x-1,y)).toBe(true);expect(isSiteWater(g,g.board[y][x-2].site!,x-2,y)).toBe(false);}
 });
 it('Vaults trigger once on an actual stop, including an opposing Avatar, and that player selects decks and skips their own next turn',async()=>{
   const g=world(),av=g.avatars[1];const x=av.x,y=av.y-1;g.board[y][x].site!.name='Vaults of Zul';g.board[y][x].site!.controller=2;
   g.decks[1].atlas=[card('Valley') as Extract<Card,{kind:'Site'}>];g.decks[1].spellbook=[card('Zap!'),card('Unravel')];g.decks[2].spellbook=[card('Zap!')];
   expect(moveUnitTo(g,av,x,y,'surface',{deferAdtonitumStop:true})).toBe(true);expect((g as any)._skipTurnPlayer).toBeUndefined();
   moveUnitTo(g,av,x,y+1,'surface');await run(g,()=>moveAlongBasicMovementPath(g,av,{x,y,region:'surface'}),r=>opt(r,1));
   expect([g.handAtlas[1].length,g.handSpells[1].length]).toEqual([1,2]);expect([...(g as any)._skipTurnPlayer]).toEqual([1]);
   beginTurnForTest(g);expect(g.log).toContain('Player 1 skips their turn.');expect(g.turn).toBe(2);
   moveUnitTo(g,av,x,y+1,'surface');moveUnitTo(g,av,x,y,'surface');expect((g as any)._skipTurnPlayer.size).toBe(0);
 });
 it('Undertaker can simultaneously bury and unbury, on land only; it can select a held artifact and does not grant Burrowing to its victims',async()=>{
   const g=world(),av=g.avatars[1],{x,y}=av;relic(g,'Undertaker Engine',x,y);const a=relic(g,'held',x,y,av);
   const surface=body(g,'victim',x,y,2),deep=body(g,'digger',x,y,1,{region:'underground',burrowing:true}).u;
   await run(g,()=>processUndertakerEngineAtEndOfTurn(g,1),r=>{if(r.kind!=='multi')throw Error(r.title);r.resolve([surface.u.id,deep.id,a.id]);});
   expect(deep.region).toBe('surface');expect(g.cemetery[2].map(c=>c.id)).toContain(surface.c.id);expect(a.region).toBe('underground');expect(av.carrying).not.toContain(a.id);
   g.board[y][x].site!.elements=['Water'];await run(g,()=>processUndertakerEngineAtEndOfTurn(g,1));
 });
 it('Unland Angler forces one surface step, not death or submersion when a stronger prohibition prevents the step',()=>{
   const g=world(),a=body(g,'Unland Angler',1,1,1,{region:'underwater'}).u;g.board[1][1].site!.elements=['Water'];
   const v=body(g,'walker',1,2,2).u,stuck=body(g,'immobile',0,1,2).u;Object.assign(stuck,{_immobileUnit:true});
   processUnlandAnglerAtTurnStart(g,1);expect([v.x,v.y,v.region]).toEqual([a.x,a.y,'surface']);expect([stuck.x,stuck.y]).toEqual([0,1]);expect(g.cemetery[2]).toHaveLength(0);
 });
 it('Unland Eel can decline or drag a co-located surface minion; the victim does not acquire Submerge or become tapped without text',async()=>{
   const g=world(),a=body(g,'Unland Eel').u;g.board[1][1].site!.elements=['Water'];const v=body(g,'swimmer',1,1,2,{submerge:true}).u;
   await run(g,()=>moveUnitTo(g,a,1,1,'underwater'),r=>opt(r,v.id));expect(v.region).toBe('underwater');expect(v.tapped).toBe(false);
 });
 it.each(['Verdant Knight','Weightless Squire','Yellow Knight'])('%s receives a real Lance precisely once on entry',name=>{
   const g=world(),{u,c}=body(g,name);resolveUnitEntryKeywordAbilities(g,u,c);resolveUnitEntryKeywordAbilities(g,u,c);
   expect(g.artifacts.filter(a=>a.name==='Lance'&&a.carriedBy===u.id)).toHaveLength(1);expect(unitAbilityValueNow(g,u,'airborne')).toBe(name==='Weightless Squire'?1:0);
 });
 it.each([['Wild Fanatic','charge'],['Wyvern','airborne'],['Vikings',null],['Wild Boars',null]] as const)('%s has the printed body and no unprinted movement keywords', (name,ability)=>{
   const g=world(),{u,c}=body(g,name);expect(c.power??c.atk).toBeGreaterThan(0);
   for(const k of ['charge','airborne','voidwalk','burrowing','submerge'] as const)expect(unitAbilityValueNow(g,u,k)).toBe(k===ability?1:0);
 });
 it.each(['Valley','Wasteland','Windmill'])('%s supplies only its printed element via ordinary site placement',name=>{
   const s=card(name);expect(s.kind).toBe('Site');if(s.kind!=='Site')throw Error(name);
   expect(s.elements).toEqual(name==='Valley'?['Earth']:name==='Wasteland'?['Fire']:['Earth','Air']);expect(s.siteGenesis?.length??0).toBe(0);
 });
 it('White Knight discount compares Avatar life strictly, and Vantage Hills grants range only to an already Ranged unit',()=>{
   const g=world(),c=card('White Knight');const base=modifiedCostFor(g,1,c,5);g.avatars[1].life=16;expect(modifiedCostFor(g,1,c,5)).toBe(base-2);
   const u=body(g,'Yourke Crossbowmen').u;const r=effectiveRanged(g,u);g.board[1][1].site!.name='Vantage Hills';expect(effectiveRanged(g,u)).toBe(r+1);
   const basic=body(g,'Wild Boars').u;expect(effectiveRanged(g,basic)).toBe(0);
 });
 it('Vanguard compares *all* units including the Avatar and underground challengers; Wolpertinger counts only allied dead Beast cards',()=>{
   const g=world(),k=body(g,'Vanguard Knights').u,printed=strikeDamagePlus(g,k);
   body(g,'digger',0,1,1,{region:'underground',burrowing:true});expect(strikeDamagePlus(g,k)).toBe(printed-2);
   const w=body(g,'Wolpertinger').u,initial=strikeDamagePlus(g,w);g.cemetery[1].push(card('Wild Boars'));g.cemetery[2].push(card('Wild Boars'));expect(strikeDamagePlus(g,w)).toBe(initial+1);
 });
 it('Varistus kills on entry without manufacturing a damage event; opposing Ward is not spent, allies stay, and buried occupants are not swept up',async()=>{
   const g=world(),x=1,y=1;g.board[y][x].site!.name='The Void';
   const ordinary=body(g,'warded',x,y,2,{voidwalk:true}),buried=body(g,'buried',x,y,2,{region:'underground',voidwalk:true,burrowing:true});
   Object.assign(ordinary.u,{_ward:1});const {u,c}=body(g,'Varistus the Evictor',x,y,1);
   await run(g,()=>handleUnitSummoned(g,1,u,c));expect(g.cemetery[2].map(c=>c.id)).toContain(ordinary.c.id);expect(g.board[y][x].units).toContain(buried.u);
 });
 it('Virgin in Prayer can Ward a distant ally of its controller, including an ally in another region; this is not optional',async()=>{
   const g=world(),{u,c}=body(g,'Virgin in Prayer',0,0),dest=body(g,'friend',4,3,1,{region:'underground',burrowing:true}).u;
   await run(g,()=>handleUnitSummoned(g,1,u,c),r=>{if(r.kind!=='single')throw Error(r.title);expect(r.allowCancel).toBe(false);opt(r,dest.id);});expect((dest as any)._ward).toBe(1);
 });
 it('Wraetannis Titan strikes every enemy here including the Avatar, without a retaliation or injury to an ally',async()=>{
   const g=world(),av=g.avatars[2],{x,y}=av,{u,c}=body(g,'Wraetannis Titan',x,y,1),ally=body(g,'ally',x,y).u,foe=body(g,'foe',x,y,2);
   const power=strikeDamagePlus(g,u);await run(g,()=>handleUnitSummoned(g,1,u,c));expect(av.life).toBe(20-power);expect(g.cemetery[2].map(c=>c.id)).toContain(foe.c.id);expect(ally.damage??0).toBe(0);expect(u.damage??0).toBe(0);
 });
 it('Watery Grave triggers only for actual drowning and raises the Skeleton atop the victim’s site, not its own',()=>{
   const g=world();g.board[1][0].site!.name='Watery Grave';g.board[1][1].site!.elements=['Water'];
   const v=body(g,'victim',1,1,2,{region:'underwater'}),other=body(g,'other',1,1,2);damageUnit(g,other.u,9,{sourceElement:'Water'});
   expect(g.board.flat().flatMap(c=>c.units).some(u=>u.name==='Skeleton')).toBe(false);enforceUnitRegionSurvival(g,v.u,'drowning');expect(g.board[1][1].units.some(u=>u.name==='Skeleton'&&u.player===1)).toBe(true);expect(g.board[1][0].units.some(u=>u.name==='Skeleton')).toBe(false);
 });
 it('Weathered Trunks checks an opposing occupant of the entire allied site on a cast, not on a non-cast summon',()=>{
   const g=world(),{c}=body(g,'Weathered Trunks',0,0);expect(canSummonHere(g,1,1,1,'surface',c,{casting:true})).toBe(false);expect(canSummonHere(g,1,1,1,'surface',c)).toBe(true);
   body(g,'enemy',1,1,2,{region:'underground',burrowing:true});expect(canSummonHere(g,1,1,1,'surface',c,{casting:true})).toBe(true);
 });
 it('Wedding Hall looks for both named Knights at the site, not who controls them or whether they are on the surface',()=>{
   const g=world();g.board[1][1].site!.name='Wedding Hall';body(g,'King Arthur',1,1,2);body(g,'Guinevere',1,1,1,{region:'underground',burrowing:true});beginTurnForTest(g);expect(g.winner).toBe(1);
 });
 it('Whirling Blades completes movement before one simultaneous strike per enemy anywhere on the complete traversed path; zero steps strikes nobody',()=>{
   const g=world(),u=body(g,'striker').u,start=body(g,'start',1,1,2,{power:10}).u,turn=body(g,'turn',2,1,2,{power:10}).u;
   const prepare=()=>Object.assign(g,{_pendingWhirling:{pid:1,unitId:u.id,stepsLeft:2}});
   prepare();resolveWhirlingBladesClick(g,4,3);expect(start.damage??0).toBe(0);prepare();
   resolveWhirlingBladesClick(g,2,1);expect(turn.damage??0).toBe(0);resolveWhirlingBladesClick(g,1,1);expect([start.damage,turn.damage]).toEqual([3,3]);
 });
 async function castWhirlingBlades(g: Game, x: number, y: number, recipient: string) {
   for (const cell of g.board.flat()) if (cell.site) cell.site.elements = ['Air'];
   const blades = card('Whirling Blades');
   if (blades.kind !== 'Spell') throw Error('Missing printed Whirling Blades spell');
   g.handSpells[1].push(blades);
   const before = availableMana(g, 1);
   await run(g, async () => {
     await beginCastFromHand(g, 1, blades.id);
     await resolvePendingPlayOnCell(g, x, y);
   }, prompt => {
     if (prompt.kind === 'confirm') return prompt.resolve(true);
     if (prompt.kind !== 'single') throw Error(prompt.title);
     const option = prompt.options.find(choice => choice.label.includes(recipient));
     if (!option) throw Error(`Missing Whirling Blades option for ${recipient}: ${prompt.title}`);
     prompt.resolve(option.value);
   });
   expect(g.handSpells[1].some(entry => entry.id === blades.id)).toBe(false);
   expect(g.cemetery[1].filter(entry => entry.id === blades.id)).toHaveLength(1);
   expect(availableMana(g, 1)).toBe(before - blades.cost);
 }
 it('Whirling Blades resolves with zero strikes when Cerberus already shares its Avatar’s location', async () => {
   const g = world(), avatar = g.avatars[1];
   const cerberus = body(g, 'Cerberus in Chains', avatar.x, avatar.y).u;
   const start = body(g, 'same square', avatar.x, avatar.y, 2, {power: 10}).u;
   const further = body(g, 'one step away', avatar.x - 1, avatar.y, 2, {power: 10}).u;
   await castWhirlingBlades(g, avatar.x, avatar.y, cerberus.name);
   expect(g).not.toHaveProperty('_pendingWhirling');
   resolveWhirlingBladesClick(g, further.x, further.y);
   expect([cerberus.x, cerberus.y]).toEqual([avatar.x, avatar.y]);
   expect([start.damage ?? 0, further.damage ?? 0]).toEqual([0, 0]);
 });
 it('Whirling Blades allows a separated Cerberus to step back to its Avatar but not beyond', async () => {
   const g = world(), avatar = g.avatars[1];
   const cerberus = body(g, 'Cerberus in Chains', avatar.x, avatar.y - 1).u;
   const start = body(g, 'starting square', cerberus.x, cerberus.y, 2, {power: 10}).u;
   const arrival = body(g, 'arrival square', avatar.x, avatar.y, 2, {power: 10}).u;
   const beyond = body(g, 'beyond the Avatar', avatar.x - 1, avatar.y, 2, {power: 10}).u;
   await castWhirlingBlades(g, cerberus.x, cerberus.y, cerberus.name);
   expect(g).toHaveProperty('_pendingWhirling');
   resolveWhirlingBladesClick(g, avatar.x, avatar.y);
   expect(g).not.toHaveProperty('_pendingWhirling');
   resolveWhirlingBladesClick(g, beyond.x, beyond.y);
   expect([cerberus.x, cerberus.y]).toEqual([avatar.x, avatar.y]);
   expect([start.damage, arrival.damage, beyond.damage ?? 0]).toEqual([5, 5, 0]);
 });
 it('an Avatar taking Whirling Blades steps strikes once per enemy; its following Cerberus does not strike', async () => {
   const g = world(), avatar = g.avatars[1];
   const cerberus = body(g, 'Cerberus in Chains', avatar.x, avatar.y).u;
   const first = body(g, 'first enemy', avatar.x, avatar.y - 1, 2, {power: 10}).u;
   const second = body(g, 'second enemy', avatar.x, avatar.y - 2, 2, {power: 10}).u;
   await castWhirlingBlades(g, avatar.x, avatar.y, avatar.name);
   resolveWhirlingBladesClick(g, first.x, first.y);
   expect([cerberus.x, cerberus.y, first.damage ?? 0]).toEqual([first.x, first.y, 0]);
   resolveWhirlingBladesClick(g, second.x, second.y);
   expect([cerberus.x, cerberus.y]).toEqual([second.x, second.y]);
   expect([first.damage, second.damage]).toEqual([1, 1]);
   expect(g.log.filter(entry => entry.includes('Cerberus in Chains teleports'))).toHaveLength(2);
 });
 it('Yog-Sothoth’s occupied locations do not become Whirling Blades steps or strike targets', async () => {
   const g = world();
   g.board[0].forEach(cell => { cell.site = null; });
   const {u: yog, c: printed} = body(g, 'Yog-Sothoth', 1, 1);
   await run(g, () => handleUnitSummoned(g, 1, yog, printed));
   const enemy = body(g, 'enemy in Yog-Sothoth’s footprint', 3, 1, 2, {power: 12}).u;
   const start = {x: yog.x, y: yog.y};
   await castWhirlingBlades(g, enemy.x, enemy.y, yog.name);
   expect(g).not.toHaveProperty('_pendingWhirling');
   expect(yog).toMatchObject(start);
   expect(enemy.damage ?? 0).toBe(0);
 });
 it('Vesper Swarm flies to a wounded ally via a real path and cannot bypass a void barrier, and Wuthering Heights can lend flight to an enemy',async()=>{
   const g=world(),swarm=body(g,'Vesper Swarm',0,0).u,target=body(g,'wounded',2,0,1,{damage:1}).u;
   for(const row of g.board)row[1].site=null;await expect(flyVesperSwarm(g,swarm,target)).resolves.toBe(false);expect([swarm.x,swarm.y]).toEqual([0,0]);g.board[0][1].site=g.board[0][0].site;
   await run(g,()=>flyVesperSwarm(g,swarm,target),r=>opt(r,0));expect(swarm.x).toBe(2);expect((swarm as any)._vesperTurn).toBe(g.turnNumber);
   const site=g.board[1][2].site!,foe=body(g,'foe',2,1,2).u;site.name='Wuthering Heights';expect(flyFromWutheringHeights(g,site,foe,3,2)).toBe(true);expect(foe.x).toBe(3);expect(flyFromWutheringHeights(g,site,foe,2,0)).toBe(false);
 });
 it('Willing Tribute really sacrifices; a Ward cannot preserve the cost and a diagonally situated Evil ally is ineligible',()=>{
   const g=world(),t=body(g,'Willing Tribute'),evil=body(g,'demon',2,2,1,{tapped:true,subTypes:['Evil']}).u;Object.assign(t.u,{_ward:1});
   expect(sacrificeWillingTribute(g,t.u,evil)).toBe(false);moveUnitTo(g,evil,1,2,'surface');expect(sacrificeWillingTribute(g,t.u,evil)).toBe(true);expect(g.cemetery[1].map(c=>c.id)).toContain(t.c.id);expect(evil.tapped).toBe(false);
 });
 it('Wildfire uses and moves the physical single-site aura, keeps separate visited lists, and sends an exhausted aura to its owner',async()=>{
   const g=world();for(const row of g.board)for(const c of row)c.site=null;for(const x of [1,2])g.board[1][x].site={id:'site'+x,type:'Site',name:'Valley',controller:1,isWater:false,elements:[]};
   const f:Game['auras'][number]={kind:'Aura',id:'one',name:'Wildfire',element:'Fire',cost:4,threshold:{},shape:'single',player:1,anchor:{x:1,y:1}};g.auras.push(f);trackAuraSourceCard(g,f,1,card('Wildfire'));const u=body(g,'resident',1,1,2,{power:8}).u;
   await run(g,()=>resolvePhysicalWildfires(g));expect(u.damage).toBe(3);expect(f.anchor).toEqual({x:2,y:1});await run(g,()=>resolvePhysicalWildfires(g));expect(g.auras).not.toContain(f);expect(g.cemetery[1].map(c=>c.name)).toContain('Wildfire');
 });
 it('Year of the Blaze destroys sites, minions, artifacts and overlapping auras as actual permanents, not damage or a renamed site',()=>{
   const g=world();const spot=g.board[1][1].site!,a=relic(g,'relic',1,1),u=body(g,'warded',1,1,2);Object.assign(u.u,{_ward:1});
   const aff=(id:string,n:string)=>{const a:Game['auras'][number]={kind:'Aura',id,name:n,player:1,cost:0,threshold:{},element:'Fire',shape:'2x2',anchor:{x:1,y:1}};g.auras.push(a);trackAuraSourceCard(g,a,1,card(n));};
   aff('year','Year of the Blaze');aff('other','Silence');processYearOfTheBlazeAtTurnStart(g,1);expect(g.board[1][1].site).toMatchObject({name:'Rubble'});expect(g.auras).toHaveLength(0);expect(g.artifacts).not.toContain(a);expect(g.cemetery[1].map(c=>c.id)).toContain(spot.id);expect(g.cemetery[2].map(c=>c.id)).toContain(u.c.id);
 });
 it('Vesuvius sacrifices its real card then damages units on its own and adjacent sites, including buried occupants, once',()=>{
   const g=world(),s=g.board[1][1].site!;s.name='Vesuvius';for(const row of g.board)for(const c of row)c.site!.elements=['Fire'];
   const own=body(g,'own',1,1,1,{power:8}).u,below=body(g,'below',2,1,2,{power:9,region:'underground',burrowing:true}).u;
   expect(eruptVesuvius(g,1,s)).toBe(true);expect([own.damage,below.damage]).toEqual([3,3]);expect(g.board[1][1].site?.rubble).toBe(true);expect(g.cemetery[1].map(c=>c.id)).toContain(s.id);
 });
 it('a Root Spider arriving at the far side disables Yog immediately and causes one banishment, even though its printed size is unchanged',async()=>{
   const g=world();g.board[0].forEach(c=>c.site=null);const yog=body(g,'Yog-Sothoth',0,1);await run(g,()=>handleUnitSummoned(g,1,yog.u,yog.c));
   const root=body(g,'Root Spider',4,3,2,{region:'underground'});await run(g,()=>handleUnitSummoned(g,2,root.u,root.c));expect(g.banished[1].map(c=>c.id)).toContain(yog.c.id);
 });
 it('Vikings raid friend and foe together: Yourke takes this non-strike ability damage but prevents ranged-strike damage',()=>{
   const g=world(),v=body(g,'Vikings').u,y=body(g,'Yourke Crossbowmen',2,1,2).u,friend=body(g,'friend',2,1,1,{power:6}).u;v.ranged=1;
   damageUnit(g,y,1,{sourceUnit:v,isRangedStrike:true});expect(y.damage??0).toBe(0);expect(raidWithVikings(g,v,2,1)).toBe(true);expect([y.damage,friend.damage,v.tapped]).toEqual([2,2,true]);
 });
 it('Wicked Witches weaken each other but not themselves, and a silenced source supplies no penalty',()=>{
   const g=world(),u=body(g,'Wicked Witch').u,base=strikeDamagePlus(g,u),v=body(g,'Wicked Witch',2,1,2).u;v.id='other-witch';
   expect(strikeDamagePlus(g,u)).toBe(Math.max(0,base-2));(g as any)._tempSilencedUnits={[v.id]:g.turnNumber};expect(strikeDamagePlus(g,u)).toBe(base);
 });
 it('Warp Spasm can double the same allied minion twice, including current power increases, and kills instead of dealing preventable damage',async()=>{
   const g=world(),v=body(g,'Vanguard Knights').u;const before=strikeDamagePlus(g,v);await run(g,()=>spell(g,'Warp Spasm',{x:v.x,y:v.y}));expect(strikeDamagePlus(g,v)).toBe(before*2);
   await run(g,()=>spell(g,'Warp Spasm',{x:v.x,y:v.y}));expect(strikeDamagePlus(g,v)).toBe(before*4);Object.assign(v,{_ward:1});processWarpSpasmAtEndOfTurn(g,1);expect(g.cemetery[1].map(c=>c.name)).toContain(v.name);
 });
 it('Whirlwind rotates the four physical positions, preserves depths and cannot push its surface unit into bare void',async()=>{
   const g=world(),a=body(g,'A',1,1).u,b=body(g,'B',2,1,2).u,c=body(g,'below',1,2,2,{region:'underground',burrowing:true}).u;g.board[2][2].site=null;
   await run(g,()=>spell(g,'Whirlwind',{x:1,y:1}),r=>opt(r,1));expect([a.x,a.y,b.x,b.y,c.region]).toEqual([2,1,2,1,'underground']);
 });
 it('Wave of Eviction starts with enemies on the source water site; the wave, not its passengers, can cross an empty void',async()=>{
   const g=world(),source=g.board[1][0].site!;source.elements=['Water'];const frog=body(g,'frog',0,1,2,{region:'underwater',submerge:true}).u;
   g.board[1][2].site=null;await run(g,()=>spell(g,'Wave of Eviction',{x:0,y:1}),r=>opt(r,1));expect([frog.x,frog.y,frog.region]).toEqual([1,1,'underwater']);expect(isSiteWater(g,g.board[1][4].site!,4,1)).toBe(true);
 });
 it('Wreathed grants both sides Ward at the zero center and deals two to each friendly or enemy surrounding minion; empty centers are legal',async()=>{
   const g=world(),u=body(g,'center',1,1,2).u,a=body(g,'ally',0,0,1,{power:6}).u,b=body(g,'enemy',2,2,2,{power:6}).u;
   await run(g,()=>spell(g,'Wreathed in Righteousness',{x:1,y:1}));expect((u as any)._ward).toBe(1);expect([u.damage??0,a.damage,b.damage]).toEqual([0,2,2]);
   expect(await spell(g,'Wreathed in Righteousness',{x:4,y:3})).toBe(true);
 });
 it('Wind Sylph may push itself after casting Magic; push is one adjacent step and never changes region',async()=>{
   const g=world(),s=body(g,'Wind Sylph').u;g.board[1][2].site=null;
   await run(g,()=>windSylphAfterSpell(g,1,s),r=>{if(r.kind!=='single')throw Error(r.title);if(r.options.some(o=>o.value===s.id))opt(r,s.id);else {expect(r.options.every(o=>!String(o.label).includes('void'))).toBe(true);opt(r,0);}});
   expect(Math.abs(s.x-1)+Math.abs(s.y-1)).toBe(1);expect(s.region).toBe('surface');
 });
 it('Wicker Manikin is its own 1-power Automaton and non-Fire caster; it cannot give those credentials to a bearer',()=>{
   const g=world(),a=relic(g,'Wicker Manikin',1,1);onArtifactConjured(g,a);const u=g.board[1][1].units.find(u=>u.name==='Wicker Manikin')!;
   expect(strikeDamagePlus(g,u)).toBe(1);expect(unitCanCastElement(g,u,'Air',{Air:1})).toBe(true);expect(unitCanCastElement(g,u,'Fire',{Fire:1})).toBe(false);expect(g.artifacts.filter(b=>b.id===a.id)).toHaveLength(1);
 });
 it('Undesirables forbid an ally entering their site, including a summon, unless they lose their text; an enemy may still move there',()=>{
   const g=world(),u=body(g,'Undesirables',1,1,1,{region:'underground'}).u,v=body(g,'ally',0,1),opp=body(g,'opp',0,1,2).u;
   expect(canSummonHere(g,1,1,1,'surface',v.c,{casting:true})).toBe(false);expect(moveUnitTo(g,v.u,1,1,'surface')).toBe(false);expect(moveUnitTo(g,opp,1,1,'surface')).toBe(true);
   (g as any)._tempSilencedUnits={[u.id]:g.turnNumber};expect(moveUnitTo(g,v.u,1,1,'surface')).toBe(true);
 });
 it('Varmint protects Beasts in the subsurface too; Witherwing may rescue a truly weaker ally without copying the physical card',async()=>{
   const g=world(),site=g.board[1][1].site!;site.name='Varmint Warrens';const beast=body(g,'Wild Boars',1,1,2,{region:'underground',burrowing:true}).u;
   applyHoundsAuraForAll(g);expect((beast as any)._varmintProtected).toBe(true);const h=body(g,'Witherwing Hero',1,1,1,{power:7}).u,w=body(g,'friend',1,1,1);
   await run(g,()=>maybeHandleWitherwingRescues(g,g.avatars[2],[w.u],g.board[1][1]),r=>{if(r.kind!=='confirm')throw Error(r.title);r.resolve(true);});expect(g.handSpells[1].map(c=>c.id)).toContain(w.c.id);expect(g.board[1][1].units).toContain(h);
 });
 it('Vampire Bats heal only for an actual strike on an enemy unit, not for another ability that deals damage',()=>{
   const g=world(),v=body(g,'Vampire Bats').u,t=body(g,'enemy',1,1,2,{power:6}).u;g.avatars[1].life=12;
   damageUnit(g,t,1,{sourceUnit:v,isDamage:true});expect(g.avatars[1].life).toBe(12);damageUnit(g,t,2,{sourceUnit:v,isRangedStrike:false});expect(g.avatars[1].life).toBe(14);
 });
});
