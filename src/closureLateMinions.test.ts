import {describe,it,expect,vi} from 'vitest';
import {readFileSync} from 'node:fs';
import {activateRiderAction,activateTringh,applyWildHuntAura,availableMana,beginTurnForTest,buildPlayablePoolRows,canDefendAtBattleLocation,damageUnit,empowerVril,endTurnForTest,grantWard,handleUnitSummoned,harpoonMinion,harpoonTargets,isMinionDisabledHere,killUnitDirect,mapRowToCard,modifiedCostFor,moveUnitTo,neighborsFor,normalizePoolRows,pickUpArtifacts,processThingInIceAtEndOfTurn,processToothFaeriesAtTurnStart,pudgeButcherHook,recomputeSwivenScoutIntel,settleTriggeredWork,shedWaterSkin,startGameForTest,strikeDamagePlus,thunderstep,unitAbilityValueNow,untapMinionOrAvatar,wardCount,withLiveGameProviderForTest,withModalQueueForTest,type Artifact,type Card,type Game,type Token} from './App';
import {placeIronShackles} from './App';
type Req=Parameters<Parameters<typeof withModalQueueForTest>[0]>[0];
const rows=buildPlayablePoolRows(normalizePoolRows(JSON.parse(readFileSync(new URL('../public/cards.sorcery.pool.json',import.meta.url),'utf8'))));
let serial=0;
function board(){
 const av=(id:string):Extract<Card,{kind:'Avatar'}>=>({id,name:'Sorcerer',kind:'Avatar',element:'Water',power:1,life:20,code:'SORCERER'});
 const g=startGameForTest({avatars:{1:{card:av('1')},2:{card:av('2')}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});
 g.turn=1;g.turnNumber=4;g.phase='Main';g.board.forEach((r,y)=>r.forEach((cell,x)=>{cell.site={id:'site'+x+y,type:'Site',controller:1,name:'Plain',isWater:false,elements:[]};}));return g;
}
function water(g:Game,x:number,y:number){Object.assign(g.board[y][x].site!,{elements:['Water'],isWater:true});}
function unit(g:Game,name:string,p:1|2=1,x=1,y=1,region:Token['region']='surface'){
 const row=rows.find(r=>r.name===name);
 const card:Extract<Card,{kind:'Unit'}>=row?mapRowToCard(row)! as Extract<Card,{kind:'Unit'}>:{name,kind:'Unit',element:'Earth',subTypes:['Mortal'],power:6,cost:2,threshold:{},id:'stub',spellcaster:false};
 const src={...card,id:'physical-'+(++serial)},u={...src,id:'unit-'+serial,kind:'Token',x,y,region,player:p,tapped:false,carrying:[],_srcCard:src} as unknown as Token;
 g.board[y][x].units.push(u);return u;
}
function artifact(g:Game,id:string,cost:number,bearer?:Token|Game['avatars'][1]){
 const src:Card={id:'physical-'+id,name:id,kind:'ArtifactCard',cost};
 const a:Artifact={id,name:id,kind:'Artifact',x:bearer?.x??1,y:bearer?.y??1,region:bearer?.region??'surface',player:bearer?.player??null,owner:2,cost,carriedBy:bearer?.id};
 Object.assign(a,{_srcCard:src});g.artifacts.push(a);if(bearer)bearer.carrying.push(id);else g.board[a.y][a.x].artifacts.push(a);return a;
}
const noPrompt=(r:Req)=>{throw Error('Unexpected '+r.title)};
async function act(g:Game,fn:()=>unknown,choose:(r:Req)=>void=noPrompt){
 await withLiveGameProviderForTest(()=>g,()=>withModalQueueForTest(choose,async()=>{await settleTriggeredWork(g,fn);}));
}
const enter=(g:Game,u:Token)=>handleUnitSummoned(g,u.player,u,(u as any)._srcCard);
const silence=(g:Game,u:Token)=>{((g as any)._tempSilencedUnits??={})[u.id]=g.turnNumber};
describe('late minions: activated choices, projectiles and passengers',()=>{
 it('Ormund Harpooneers can reel a submerged target across regions but cannot target Stealth or dry land',async()=>{
  const g=board(),h=unit(g,'Ormund Harpooneers'),wet=unit(g,'Target',2,2,1,'underwater'),dry=unit(g,'Dry',2,1,2),hidden=unit(g,'Hidden',2,2,1);water(g,2,1);hidden.stealth=true;
  const offered=harpoonTargets(g,h).map(t=>t.id);expect(offered).toContain(wet.id);expect(offered).not.toContain(dry.id);expect(offered).not.toContain(hidden.id);
  await act(g,()=>harpoonMinion(g,h,wet.id));expect(wet).toMatchObject({x:1,y:1,region:'surface',damage:1});expect(h.tapped).toBe(true);
 });
 it('Pudge Butcher hooks along an actual projectile path and only offers a fight on arrival',async()=>{
  const g=board(),p=unit(g,'Pudge Butcher',1,0,1),t=unit(g,'Victim',2,2,1);const site=g.board[1][1].site;g.board[1][1].site=null;
  await act(g,()=>pudgeButcherHook(g,p,'E'));expect(t.x).toBe(2);g.board[1][1].site=site;
  await act(g,()=>pudgeButcherHook(g,p,'E'),r=>{if(r.kind!=='confirm')throw Error(r.title);r.resolve(false);});expect(t.x).toBe(0);expect(t.damage??0).toBe(0);
 });
 it('Thieving Magpie chooses carried cheap artifacts including an Avatar’s, not protected or expensive gear',async()=>{
  const g=board(),av=g.avatars[2],m=unit(g,'Thieving Magpie',1,av.x,av.y),secret=unit(g,'Hidden',2,av.x,av.y);
  secret.stealth=true;const low=artifact(g,'cheap',1,av),free=artifact(g,'free',0,av),big=artifact(g,'costly',2,av),hidden=artifact(g,'hidden',1,secret);
  await act(g,()=>pickUpArtifacts(g,1,m.id),r=>{if(r.kind!=='multi')throw Error(r.title);expect(r.options.map(o=>o.value).sort()).toEqual([low.id,free.id].sort());r.resolve([low.id]);});
  expect(low.carriedBy).toBe(m.id);expect(m.carrying).toEqual([low.id]);expect([free,big,hidden].map(a=>a.carriedBy)).toEqual([av.id,av.id,secret.id]);
 });
 it('Thundering Giant can teleport while tapped and taps only the other units at its arrival location',async()=>{
  const g=board(),giant=unit(g,'Thundering Giant'),enemy=unit(g,'Enemy',2,2,2),ally=unit(g,'Ally',1,2,2),below=unit(g,'Below',2,2,2,'underground');giant.tapped=true;
  await act(g,()=>thunderstep(g,giant),r=>{if(r.kind!=='single')throw Error();expect(r.options.map(o=>o.value)).not.toContain('1,1');r.resolve('2,2');});
  expect([giant.x,giant.y]).toEqual([2,2]);expect([enemy.tapped,ally.tapped,below.tapped]).toEqual([true,true,false]);expect(await thunderstep(g,giant)).toBe(false);
 });
 it('Tringh Constrictor carries a disabled but present ally, then kills instead of an effect untap',async()=>{
  const g=board(),snake=unit(g,'Tringh Constrictor'),ally=unit(g,'Tufted Turtles');await act(g,()=>activateTringh(g,snake),r=>{if(r.kind!=='single')throw Error();r.resolve(null);});
  expect(isMinionDisabledHere(g,ally)).toBe(true);expect(g.board[1][1].units).toContain(ally);moveUnitTo(g,snake,2,1,'surface');expect(ally.x).toBe(2);
  expect(untapMinionOrAvatar(g,snake)).toBe(false);expect(snake.tapped).toBe(true);expect(g.cemetery[1].map(c=>c.name)).toContain('Tufted Turtles');expect(untapMinionOrAvatar(g,snake)).toBe(true);
 });
 it('Tringh Constrictor cannot crush a minion which escaped before its untap',async()=>{
  const g=board(),snake=unit(g,'Tringh Constrictor'),enemy=unit(g,'Escaped',2);
  await act(g,()=>activateTringh(g,snake),r=>{if(r.kind!=='single')throw Error();r.resolve(null);});
  expect(isMinionDisabledHere(g,enemy)).toBe(true);moveUnitTo(g,enemy,2,1,'surface',{teleport:true});
  expect(isMinionDisabledHere(g,enemy)).toBe(false);expect(untapMinionOrAvatar(g,snake)).toBe(true);expect(g.board[1][2].units).toContain(enemy);
 });
 it('Vril Revenant pays separately for each point and loses the bonuses at end of turn',async()=>{
  const g=board(),vril=unit(g,'Vril Revenant'),base=strikeDamagePlus(g,vril),before=availableMana(g,1);vril.tapped=true;
  expect(empowerVril(g,vril)).toBe(true);expect(empowerVril(g,vril)).toBe(true);expect(strikeDamagePlus(g,vril)).toBe(base+2);expect(availableMana(g,1)).toBe(before-2);
  await act(g,()=>endTurnForTest(g));expect(strikeDamagePlus(g,vril)).toBe(base);
 });
 it('War Horse carries one chosen ally, including its Avatar, to the next site',async()=>{
  const g=board(),av=g.avatars[1],h=unit(g,'War Horse',1,av.x,av.y),other=unit(g,'Other',1,av.x,av.y),enemy=unit(g,'Enemy',2,av.x,av.y);
  await act(g,()=>activateRiderAction(g,1,h.id,'pickup'),r=>{if(r.kind!=='single')throw Error();expect(r.options.map(o=>o.value)).toContain(other.id);expect(r.options.map(o=>o.value)).not.toContain(enemy.id);r.resolve(av.id);});
  expect(moveUnitTo(g,h,1,3,'surface')).toBe(true);expect(av.x).toBe(1);expect(other.x).toBe(2);expect(unitAbilityValueNow(g,h,'charge')).toBe(1);
 });
 it('Zephyranne Airship boards multiple allied minions without boarding the Avatar or opponents',async()=>{
  const g=board(),av=g.avatars[1],ship=unit(g,'Zephyranne Airship',1,av.x,av.y),a=unit(g,'A',1,av.x,av.y),b=unit(g,'B',1,av.x,av.y);unit(g,'Enemy',2,av.x,av.y);
  await act(g,()=>activateRiderAction(g,1,ship.id,'pickup'),r=>{if(r.kind!=='multi')throw Error();expect(r.options.map(o=>o.value).sort()).toEqual([a.id,b.id].sort());r.resolve([a.id,b.id]);});
  expect(neighborsFor(ship,g)).toContainEqual({x:0,y:1,region:'surface'});
  moveUnitTo(g,ship,1,2,'surface');expect([a.x,b.x,av.x]).toEqual([1,1,2]);expect(unitAbilityValueNow(g,a,'airborne')).toBe(1);
 });
 it('Yokai Kappas discards one chosen water site and consumes its activation even when untapping is prevented',async()=>{
  const g=board(),k=unit(g,'Yokai Kappas');k.tapped=true;unit(g,'Rhitta Gawr of Snowdonia',2);
  g.handAtlas[1]=[{id:'dry',name:'Plain',kind:'Site',elements:[]},{id:'wet',name:'Stream',kind:'Site',elements:['Water']},{id:'wet2',name:'Lake',kind:'Site',elements:['Water']}];
  await act(g,()=>shedWaterSkin(g,k),r=>{if(r.kind!=='single')throw Error();expect(r.options.map(o=>o.value)).toEqual(['wet','wet2']);r.resolve('wet2');});
  expect(g.cemetery[1].map(c=>c.id)).toContain('wet2');expect(k.tapped).toBe(true);expect(await shedWaterSkin(g,k)).toBe(false);
  g.turnNumber++;killUnitDirect(g,g.board[1][1].units.find(u=>u.name==='Rhitta Gawr of Snowdonia')!);
  await act(g,()=>shedWaterSkin(g,k));expect(k.tapped).toBe(false);expect(g.handAtlas[1].map(c=>c.id)).toEqual(['dry']);
 });
});
describe('late minions: continuous effects and movement permissions',()=>{
 it('Muirid Fomorians enter each depth on the correct terrain',()=>{
  const g=board(),u=unit(g,'Muirid Fomorians');const here=()=>neighborsFor(u,g).filter(q=>q.x===u.x&&q.y===u.y).map(q=>q.region);
  expect(here()).toContain('underground');expect(here()).not.toContain('underwater');expect(moveUnitTo(g,u,u.x,u.y,'underground')).toBe(true);
  expect(moveUnitTo(g,u,u.x,u.y,'surface')).toBe(true);water(g,u.x,u.y);expect(here()).toContain('underwater');expect(here()).not.toContain('underground');expect(moveUnitTo(g,u,u.x,u.y,'underwater')).toBe(true);
 });
 it('Pirate Ship sails to water but not land',()=>{
  const g=board(),u=unit(g,'Pirate Ship');water(g,1,1);water(g,2,1);
  expect(neighborsFor(u,g)).toContainEqual({x:2,y:1,region:'surface'});expect(neighborsFor(u,g)).not.toContainEqual({x:0,y:1,region:'surface'});
 });
 it('Swiven Scout reveals only an enemy within its current range of motion',async()=>{
  const g=board(),u=unit(g,'Swiven Scout',1,0,0);await act(g,()=>enter(g,u));expect((g as any)._swivenIntel[2].map((e:any)=>e.unitId)).toContain(u.id);
  moveUnitTo(g,u,0,1,'surface');expect((g as any)._swivenIntel[2]).toHaveLength(0);moveUnitTo(g,u,1,0,'surface');expect((g as any)._swivenIntel[2]).toHaveLength(1);
  silence(g,u);recomputeSwivenScoutIntel(g);expect((g as any)._swivenIntel[2]).toHaveLength(0);
 });
 it('The Wild Hunt grants Charge to other Spirits and Faeries on either side',()=>{
  const g=board(),hunt=unit(g,'The Wild Hunt'),ally=unit(g,'Ally',1,0,1),enemy=unit(g,'Enemy',2,2,2),mortal=unit(g,'Mortal'),below=unit(g,'Deep',2,1,1,'underground');
  for(const [u,type] of [[ally,'Spirit'],[enemy,'Faerie'],[below,'Spirit']] as const){u.subTypes=[type];(u as any)._srcCard.subTypes=[type];}
  applyWildHuntAura(g);expect([hunt,ally,enemy,mortal,below].map(u=>unitAbilityValueNow(g,u,'charge'))).toEqual([0,1,1,0,0]);
  (hunt as any)._sleepSpell=true;applyWildHuntAura(g);expect([ally,enemy].map(u=>unitAbilityValueNow(g,u,'charge'))).toEqual([0,0]);
 });
 it('The Faerie Queene prevents only nearby allied Faerie damage from sufficiently powerful units',()=>{
  const g=board(),q=unit(g,'The Faerie Queene'),ally=unit(g,'Faerie',1,2,2),src=unit(g,'Powerful',2);ally.subTypes=['Faerie'];(ally as any)._srcCard.subTypes=['Faerie'];
  damageUnit(g,ally,1,{sourceUnit:src});expect(ally.damage??0).toBe(0);src.power=3;damageUnit(g,ally,1,{sourceUnit:src});expect(ally.damage).toBe(1);
  src.power=5;(q as any)._sleepSpell=true;damageUnit(g,ally,1,{sourceUnit:src});expect(ally.damage).toBe(2);
 });
 it('Tragedy Worrywart distinguishes Magic from unit damage and loses prevention while silenced',()=>{
  const g=board(),w=unit(g,'Tragedy Worrywart'),t=unit(g,'Target',2,2,2),source=unit(g,'Source');
  damageUnit(g,t,1,{sourceMagic:true});expect(t.damage??0).toBe(0);damageUnit(g,t,1,{sourceUnit:source});expect(t.damage).toBe(1);
  silence(g,w);damageUnit(g,t,1,{sourceMagic:true});expect(t.damage).toBe(2);
 });
 it('Zeppelin of Zealots flies while Warded and lands when the mark breaks',async()=>{
  const g=board(),z=unit(g,'Zeppelin of Zealots'),attacker=unit(g,'Attacker',2);
  await act(g,()=>enter(g,z));expect(wardCount(z)).toBe(1);expect(unitAbilityValueNow(g,z,'airborne')).toBe(1);
  damageUnit(g,z,1,{sourceUnit:attacker});expect(wardCount(z)).toBe(0);expect(unitAbilityValueNow(g,z,'airborne')).toBe(0);
 });
 it('Zombie Horde can defend here but may never move to defend',async()=>{
  const g=board(),h=unit(g,'Zombie Horde');await act(g,()=>enter(g,h));expect(canDefendAtBattleLocation(h,h.x,h.y,h.region)).toBe(true);
  expect(canDefendAtBattleLocation(h,2,h.y,h.region)).toBe(false);expect(canDefendAtBattleLocation(h,h.x,h.y,'underground')).toBe(false);
 });
});
describe('late minions: turn windows, zone changes and triggered choices',()=>{
 it('Màzuj Ifrit charges only its controller on their own start',async()=>{
  const g=board(),u=unit(g,'Màzuj Ifrit');await act(g,()=>beginTurnForTest(g));expect(g.avatars[1].life).toBe(18);
  g.turn=2;g.turnNumber++;await act(g,()=>beginTurnForTest(g));expect([g.avatars[1].life,g.avatars[2].life]).toEqual([18,20]);
  g.turn=1;g.turnNumber++;(u as any)._sleepSpell=true;await act(g,()=>beginTurnForTest(g));expect(g.avatars[1].life).toBe(18);
 });
 it('Puppet Master layers simultaneous control over tapped minions until each source leaves',async()=>{
  const g=board(),enemy=unit(g,'Tapped',2),ready=unit(g,'Ready',2),deep=unit(g,'Deep',2,1,1,'underground');enemy.tapped=true;deep.tapped=true;
  const a=unit(g,'Puppet Master');await act(g,()=>enter(g,a));expect([enemy.player,ready.player,deep.player]).toEqual([1,2,2]);
  const b=unit(g,'Puppet Master');await act(g,()=>enter(g,b));killUnitDirect(g,a);expect(enemy.player).toBe(1);killUnitDirect(g,b);expect(enemy.player).toBe(2);
 });
 it('Tax Collector stacks only during the opponent’s next actual turn',async()=>{
  const g=board(),c:Card={kind:'Spell',id:'spell',name:'Spell',cost:3,element:'Earth',threshold:{}};for(let i=0;i<2;i++){const u=unit(g,'Tax Collector');await act(g,()=>enter(g,u));}
  expect(modifiedCostFor(g,2,c,3)).toBe(3);g.turnNumber++;await act(g,()=>beginTurnForTest(g));expect(modifiedCostFor(g,2,c,3)).toBe(3);
  g.turn=2;g.turnNumber++;await act(g,()=>beginTurnForTest(g));expect(modifiedCostFor(g,2,c,3)).toBe(5);expect(modifiedCostFor(g,1,c,3)).toBe(3);
  g.turn=1;g.turnNumber++;await act(g,()=>beginTurnForTest(g));expect(modifiedCostFor(g,2,c,3)).toBe(3);
 });
 it('Thing in the Ice thaws after three controller turns, not enemy turns',async()=>{
  const g=board(),t=unit(g,'Thing in the Ice');await act(g,()=>enter(g,t));expect(isMinionDisabledHere(g,t)).toBe(true);expect(t.tapped).toBe(false);
  damageUnit(g,t,1,{sourceMagic:true});expect(t.damage??0).toBe(0);damageUnit(g,t,1,{sourceUnit:g.avatars[2]});expect(t.damage).toBe(1);
  processThingInIceAtEndOfTurn(g,2);for(let i=0;i<2;i++)processThingInIceAtEndOfTurn(g,1);expect(isMinionDisabledHere(g,t)).toBe(true);
  processThingInIceAtEndOfTurn(g,1);expect(isMinionDisabledHere(g,t)).toBe(false);damageUnit(g,t,1,{sourceMagic:true});expect(t.damage).toBe(2);
 });
 it('Thing in the Ice can still be targeted by the Iron Shackles Artifact spell',async()=>{
  const g=board(),t=unit(g,'Thing in the Ice',2);await act(g,()=>enter(g,t));
  const a:Artifact={id:'shackles',name:'Iron Shackles',kind:'Artifact',player:1,owner:1,x:0,y:0,region:'surface'};
  expect(placeIronShackles(g,1,a,t.id,g.avatars[1])).toBe(true);expect(a.carriedBy).toBe(t.id);
 });
 it('Tooth Faeries must tap one legal nearby enemy and respect Ward',async()=>{
  const g=board(),f=unit(g,'Tooth Faeries'),a=unit(g,'Warded',2),b=unit(g,'Hidden',2),c=unit(g,'Legal',2,2,2),deep=unit(g,'Deep',2,1,1,'underground');
  b.stealth=true;grantWard(a,1,g);await act(g,()=>processToothFaeriesAtTurnStart(g,1),r=>{if(r.kind!=='single')throw Error();const ids=r.options.map(o=>o.value);
    expect(r.allowCancel).toBe(false);expect(ids).toEqual(expect.arrayContaining([a.id,c.id]));expect(ids).not.toContain(b.id);expect(ids).not.toContain(deep.id);r.resolve(a.id);});
  expect(wardCount(a)).toBe(0);expect(a.tapped).toBe(false);expect(c.tapped).toBe(false);silence(g,f);await act(g,()=>processToothFaeriesAtTurnStart(g,1));
 });
 it('Vandal Imp destroys exactly the randomly selected physical artifact',async()=>{
  const g=board(),imp=unit(g,'Vandal Imp'),a=artifact(g,'first',1),b=artifact(g,'second',2);const roll=vi.spyOn(Math,'random').mockReturnValue(.95);
  try{await act(g,()=>enter(g,imp));expect(g.artifacts).toEqual([a]);expect(g.cemetery[2].map(c=>c.id)).toContain('physical-'+b.id);}finally{roll.mockRestore();}
 });
 it('Wayfaring Pilgrim may draw on first corner visits, even belowground, but not revisits',async()=>{
  const g=board(),p=unit(g,'Wayfaring Pilgrim',1,1,0,'underground');p.burrowing=true;(p as any)._srcCard.burrowing=true;
  g.decks[1].atlas.push({kind:'Site',id:'map',name:'Stream',elements:['Water']});
  await act(g,()=>moveUnitTo(g,p,0,0,'underground'),r=>{if(r.kind!=='single')throw Error();expect(r.allowCancel).toBe(true);r.resolve('atlas');});
  expect(g.handAtlas[1].map(c=>c.id)).toContain('map');g.decks[1].atlas.push({kind:'Site',id:'spare',name:'Plain',elements:[]});
  await act(g,()=>{moveUnitTo(g,p,1,0,'underground');moveUnitTo(g,p,0,0,'underground');});expect(g.decks[1].atlas).toHaveLength(1);
 });
});
