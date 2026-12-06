import {describe,it,expect} from 'vitest';
import {activateAvatarSpecialForTest,useImposterMask,availableMana,forcePlaceSite,hummingHummocksProtects,runPlacedSiteGenesisForTest,activateRiderAction,applyHornOfCaerleonAura,applyHoundsAuraFromUnit,awakenSiteAsMinion,grantUnitStealth,grantWard,handleUnitSummoned,isMinionDisabledHere,isSiteWater,killUnitDirect,mapRowToCard,moveUnitTo,normalizePoolRows,onArtifactConjured,processIgnitedAtEndOfTurn,projectileBlockedBySite,settleTriggeredWork,startGameForTest,strikeDamagePlus,syncInfusionFactoryAutomata,threshold,wardCount,withModalQueueForTest,type Artifact,type Card,type Game,type PlayerId,type Token} from './App';
import {readFileSync} from 'node:fs';
import {runSpell} from './abilities/spells';
const av=(id:string):Extract<Card,{kind:'Avatar'}>=>({id,kind:'Avatar',name:'Sorcerer',code:'SORCERER',element:'Earth',power:1,life:20});
function board(){const g=startGameForTest({avatars:{1:{card:av('a')},2:{card:av('b')}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});g.phase='Main';g.turn=1;g.turnNumber=3;g.firstTurnSiteLock={1:false,2:false};
 for(const [y,row] of g.board.entries())for(const [x,c] of row.entries())c.site={id:`s${x}:${y}`,type:'Site',name:'Plain',controller:1,isWater:false,elements:['Earth']};return g;}
const card=(name:string,plus:Partial<Extract<Card,{kind:'Unit'}>>={}):Extract<Card,{kind:'Unit'}>=>({name,id:name,kind:'Unit',element:'Earth',power:12,cost:1,threshold:{},spellcaster:false,...plus});
function unit(g:Game,name:string,x=1,y=1,plus:Partial<Token>={}){const c=card(name),t={...c,_srcCard:c,id:'u-'+name,name,x,y,region:'surface',kind:'Token',player:1,damage:0,carrying:[],tapped:false,summonedThisTurn:false,...plus} as Token;g.board[y][x].units.push(t);return t;}
const spell=(name:string):Extract<Card,{kind:'Spell'}>=>({name,id:name,kind:'Spell',cost:1,threshold:{},element:'Fire'});
const here=(g:Game,t:Token)=>g.board.flat().some(c=>c.units.some(u=>u.id===t.id));
function gear(g:Game,b:Token,name:string,owner:PlayerId=b.player){const a:Artifact={id:'art-'+name,kind:'Artifact',name,player:b.player,owner,x:b.x,y:b.y,region:b.region,carriedBy:b.id};g.artifacts.push(a);b.carrying.push(a.id);return a;}
const gen=(g:Game,t:Token)=>settleTriggeredWork(g,()=>handleUnitSummoned(g,t.player,t,(t as any)._srcCard));

describe('Phase 06 | Horn to Incinerate',()=>{
 it.each(['accept','decline','silenced'])('Humble Village waits for the decision before payment, and a silenced entry has none: %s',async mode=>{
    const g=board();if(mode==='silenced')(g as any)._leadworksSilence=[{x:1,y:1,expiresOnPid:1}];
    const mana=availableMana(g,1);let prompts=0;
    await withModalQueueForTest(q=>{if(q.kind!=='confirm')throw Error(q.title);prompts++;expect(availableMana(g,1)).toBe(mana);q.resolve(mode==='accept');},()=>
      settleTriggeredWork(g,()=>{forcePlaceSite(g,1,1,1,{id:'v',kind:'Site',elements:[],name:'Humble Village'},'test');}));
    expect(prompts).toBe(mode==='silenced'?0:1);expect(g.board[1][1].units.filter(u=>u.name==='Foot Soldier')).toHaveLength(mode==='accept'?1:0);
    expect(availableMana(g,1)).toBe(mana-(mode==='accept'?1:0));
 });
 it('Hummocks protection follows connected geometry; Hunter’s Lodge cannot remove Stealth from its protected enemy',async()=>{
    const g=board();g.artifacts.push({id:'globe',kind:'Artifact',name:'Magellan Globe',player:1,owner:1,x:1,y:0,region:'surface'});
    const source=g.board[1][0].site!;source.name='Humming Hummocks';const v=unit(g,'hidden',4,1,{stealth:true});
    await settleTriggeredWork(g,()=>{runPlacedSiteGenesisForTest(g,1,0,1,{id:'h',kind:'Site',name:source.name,elements:['Earth']});});
    expect(hummingHummocksProtects(g,v)).toBe(true);
    forcePlaceSite(g,2,2,0,{id:'l',kind:'Site',name:"Hunter's Lodge",elements:['Earth']},'test');expect(v.stealth).toBe(true);
 });
 it('Imperial Road offers a space through connected edges after the opponent declines',async()=>{
    const g=board();g.artifacts.push({id:'globe',kind:'Artifact',name:'Magellan Globe',player:1,owner:1,x:1,y:0,region:'surface'});
    g.board[1][4].site=null;g.handAtlas[1]=[{kind:'Site',id:'p1',name:'Outpost',elements:[]}];g.handAtlas[2]=[{kind:'Site',id:'p2',name:'Other',elements:[]}];let prompts=0;
    await withModalQueueForTest(q=>{if(q.kind==='confirm')q.resolve(++prompts===2);else if(q.kind==='single')q.resolve(q.options[0].value);else throw Error(q.title);},()=>
      settleTriggeredWork(g,()=>{forcePlaceSite(g,1,0,1,{id:'ir',kind:'Site',name:'Imperial Road',elements:[]},'test');}));
    expect((g.board[1][4].site as import('./App').Site|null)?.name).toBe('Outpost');expect(g.handAtlas[2].length).toBe(1);
 });
 it('Imposter wearing Druid summons Bruin, then loses when its physical card flips to a non-Avatar back',async()=>{
  const g=board(),a=g.avatars[1];a.name='Imposter';g.decks[1].collection=[{...av('mask'),name:'Druid',code:'DRUID'}];
  await useImposterMask({state:g,pid:1});expect(a.name).toBe('Druid');activateAvatarSpecialForTest(g,1);
  expect(g.board.flat().flatMap(c=>c.units).filter(u=>u.name==='Bruin')).toHaveLength(1);expect(g.winner).toBe(2);
 });
 it('a Magician mask does not remove Imposter’s original Atlas or prevent drawing from it',async()=>{
  const g=board(),a=g.avatars[1];a.name='Imposter';g.decks[1].collection=[{...av('mask'),name:'Magician',code:'MAGICIAN'}];await useImposterMask({state:g,pid:1});
  g.decks[1].atlas=[{id:'physical',kind:'Site',name:'Stream',elements:['Water']}];await runSpell(g,1,spell('Landmass'),{kind:'immediate'});
  expect(g.handAtlas[1][0].id).toBe('physical');expect(g.decks[1].atlas).toHaveLength(0);
 });
 it('Master Tracker and Watchtower also prevent a new Stealth mark only while an active source sees the enemy',()=>{
  const g=board(),v=unit(g,'v',1,1,{player:2}),tracker=unit(g,'Master Tracker',4,3);Object.assign(v,{_permanentStealthLoss:true,_stealthBroken:true});
  expect(grantUnitStealth(g,v)).toBe(false);g.board[3][4].units=[];const site=g.board[1][1].site!;site.name='Watchtower';
  expect(grantUnitStealth(g,v)).toBe(false);Object.assign(site,{_sinterfeeSilenced:true});expect(grantUnitStealth(g,v)).toBe(true);expect(tracker.id).toBeTruthy();
 });
 const scenarios=[['Horns of Behemoth','Fire',6,'Demon'],['Island Leviathan','Water',8,'Monster']] as const;
 it.each(scenarios)('%s awakens with original identity and affinity on neutral rubble; death yields only the site', (name,element,power,subtype)=>{
  const g=board(),cell=g.board[1][1],site=cell.site!;site.name=name;site.elements=[element];site.isWater=element==='Water';
  const physical={kind:'Site',id:'physical',name,elements:[element]};Object.assign(site,{_srcCard:physical,_ownerPid:2});
  (g as any)._tempThreshold={1:{[element]:power-2}};expect(awakenSiteAsMinion(g,1,1,1,site.id)).toBe(false);
  (g as any)._tempThreshold[1][element]++;expect(awakenSiteAsMinion(g,2,1,1,site.id)).toBe(false);
  expect(awakenSiteAsMinion(g,1,1,1,site.id)).toBe(true);const t=cell.units.find(u=>u.id===site.id) as Token;
  expect(t).toMatchObject({kind:'Token',tapped:false,power,summonedThisTurn:false,subTypes:[subtype],provides:[element]});
  expect((t as any)._srcCard).toMatchObject({kind:'Unit',power,provides:[element]});
  expect(threshold(g,1)[element]).toBe(power);expect(cell.site!.name).toBe('Rubble');expect(cell.site!.controller).toBe(null);
  expect(cell.site!.id).not.toBe(site.id);expect(isSiteWater(g,cell.site,1,1)).toBe(element==='Water');
  killUnitDirect(g,t);expect(g.cemetery[2].filter(c=>c.id===physical.id)).toEqual([physical]);expect(threshold(g,1)[element]??0).toBe(power-1);
  cell.site={id:'new',type:'Site',controller:1,name:'Plain',isWater:false,elements:[]};expect(isSiteWater(g,cell.site,1,1)).toBe(false);
 });
 it('a newly placed site retains sickness; Ward does not prohibit awakening',()=>{const g=board(),s=g.board[1][1].site!;
   Object.assign(s,{name:'Island Leviathan',enteredTurn:g.turnNumber});(g as any)._tempThreshold={1:{Water:8}};grantWard(s,1,g);
   expect(awakenSiteAsMinion(g,1,1,1,s.id)).toBe(true);const t=g.board[1][1].units[0] as Token;
   // The site could be warded; the awakened Monster is Evil and loses that mark.
   expect(t.summonedThisTurn).toBe(true);expect(wardCount(t)).toBe(0);});
 it('Horn grants Charge to both sides, only in region and range; leaving restores the actual base',()=>{const g=board(),bearer=unit(g,'bearer',0,1),other=unit(g,'other',1,2,{player:2}),under=unit(g,'under',0,1,{region:'underground'});gear(g,bearer,'Horn of Caerleon');applyHornOfCaerleonAura(g);expect(other.charge).toBe(true);expect(under.charge).toBeFalsy();g.artifacts=[];applyHornOfCaerleonAura(g);expect(other.charge).toBeFalsy();});
 it('Hounds strip the mark, not the ability to receive a new one after leaving range',()=>{const g=board(),h=unit(g,'Hounds of Ondaros'),v=unit(g,'v',2,2,{player:2,stealth:true});applyHoundsAuraFromUnit(g,h);expect(v.stealth).toBe(false);expect(grantUnitStealth(g,v)).toBe(false);g.board[1][1].units=[];expect(v.stealth).toBe(false);expect(grantUnitStealth(g,v)).toBe(true);});
 it('Hunting Party suppresses grants only in its region while active',()=>{const g=board(),h=unit(g,'Hunting Party'),v=unit(g,'v',2,2,{player:2}),under=unit(g,'below',2,2,{player:2,region:'underground'});expect(grantUnitStealth(g,v)).toBe(false);expect(grantUnitStealth(g,under)).toBe(true);(g as any)._tempSilencedUnits={[h.id]:g.turnNumber};expect(grantUnitStealth(g,v)).toBe(true);});
 it('House Arn grants other nearby allies including its Avatar; a silenced banner grants nothing',()=>{const g=board(),a=g.avatars[1],h=unit(g,'House Arn Bannerman',a.x-1,a.y),b=unit(g,'ally',a.x,a.y-1),e=unit(g,'foe',a.x,a.y-1,{player:2});expect([a,h,b,e].map(u=>strikeDamagePlus(g,u))).toEqual([2,12,13,12]);(g as any)._tempSilencedUnits={[h.id]:3};expect([a,b].map(u=>strikeDamagePlus(g,u))).toEqual([1,12]);});
 it('Horrible Hybrids is a three-cost three-power Water Monster with no Genesis',()=>{const rows=normalizePoolRows(JSON.parse(readFileSync(new URL('../public/cards.sorcery.pool.json',import.meta.url),'utf8'))),c=mapRowToCard(rows.find(r=>r.name==='Horrible Hybrids')!);expect(c).toMatchObject({kind:'Unit',cost:3,power:3,element:'Water',subTypes:['Monster']});});
 it('Hotwheel strikes the selected unit after each successful step, not its starting square',async()=>{const g=board(),wheel=unit(g,'Hotwheel',1,2,{power:2}),start=unit(g,'start',1,2),skip=unit(g,'skip',1,1),pick=unit(g,'pick',1,1,{player:2}),end=unit(g,'end',1,0);await withModalQueueForTest(q=>{if(q.kind==='single')q.resolve(pick.id);else throw Error(q.title)},()=>gen(g,wheel));expect([start,skip,pick,end].map(u=>u.damage)).toEqual([0,0,2,2]);expect(wheel.y).toBe(0);});
 it('Howl deals one face-up spell per outer void and records a real draw only for qualifying minions',async()=>{const g=board();g.board[2][0].site=null;g.board[1][4].site=null;g.board[1][1].site=null;const monster=card('Monster',{subTypes:['Monster']}),miss=spell('Miss'),bottom=spell('Bottom');g.decks[1].spellbook=[monster,miss,bottom];await runSpell(g,1,spell('Howl from Beyond'),{kind:'immediate'});expect(g.handSpells[1]).toEqual([monster]);expect(g.banished[1]).toEqual([miss]);expect(g.decks[1].spellbook).toEqual([bottom]);expect((g as any)._cardsDrawnThisTurn.counts[1]).toBe(1);});
 it('Hyperparasite keeps the disabled passenger in the realm; only forced movement carries it, and silence releases it',async()=>{const g=board(),h=unit(g,'Hyperparasite'),v=unit(g,'enemy',1,1,{player:2});await withModalQueueForTest(q=>{if(q.kind==='single')q.resolve(v.id);else throw Error(q.title)},()=>activateRiderAction(g,1,h.id,'pickup'));expect(here(g,v)).toBe(true);expect(isMinionDisabledHere(g,v)).toBe(true);expect(moveUnitTo(g,h,2,1,'surface',{sourceUnit:h})).toBe(false);expect(moveUnitTo(g,h,2,1,'surface',{sourceMagic:true,sourcePlayer:2})).toBe(true);expect(v.x).toBe(2);(g as any)._tempSilencedUnits={[h.id]:3};expect(isMinionDisabledHere(g,v)).toBe(false);expect((v as any)._ridingUnitId).toBeUndefined();});
 it('Hyter Sprites must name an actual spell; the lock belongs to the summoning controller',async()=>{const g=board(),h=unit(g,'Hyter Sprites');g.handSpells[1]=[spell('Lightning Bolt')];await withModalQueueForTest(q=>{if(q.kind!=='single')throw Error(q.title);expect(q.allowCancel).toBe(false);q.resolve('Lightning Bolt');},()=>gen(g,h));expect((g as any)._spellNameLocks).toEqual([{name:'lightning bolt',ownerPid:1}]);});
 it('I Am Colossus! conjures one ten-power Automaton and dies as one artifact',()=>{const g=board(),a:Artifact={id:'col',kind:'Artifact',name:'I Am Colossus!',player:1,owner:1,x:1,y:1,region:'surface'};g.artifacts.push(a);onArtifactConjured(g,a);syncInfusionFactoryAutomata(g);const bodies=g.board.flat().flatMap(c=>c.units).filter(u=>u.name===a.name);expect(bodies).toHaveLength(1);expect(strikeDamagePlus(g,bodies[0])).toBe(10);killUnitDirect(g,bodies[0] as Token);expect(g.cemetery[1].filter(c=>c.name===a.name)).toHaveLength(1);});
 it('Ice Lance can skip a hit; 3/2/1 counts locations and never reaches the fourth',async()=>{const g=board(),c=unit(g,'caster',0,1),o=unit(g,'origin',0,1,{player:2}),one=unit(g,'one',1,1),two=unit(g,'two',2,1),far=unit(g,'far',3,1);let i=0;await withModalQueueForTest(q=>{if(q.kind!=='single')throw Error(q.title);q.resolve(i++===0?null:0);},()=>runSpell(g,1,spell('Ice Lance'),{kind:'immediate',casterId:c.id,declaredDirection:'E'}));expect([o,one,two,far].map(u=>u.damage)).toEqual([0,2,1,0]);});
 it('Ice Shards take independent directions from the actual caster, respect Copse and hit from origin',async()=>{const g=board(),c=unit(g,'caster',1,1),a=unit(g,'east',2,1),b=unit(g,'west',0,1),blocked=unit(g,'north',1,0);g.board[0][1].site!.name='Impenetrable Copse';const answers=['W','N'];await withModalQueueForTest(q=>{if(q.kind!=='single')throw Error(q.title);q.resolve(answers.shift());},()=>runSpell(g,1,spell('Ice Shards'),{kind:'immediate',casterId:c.id,declaredDirection:'E'}));expect([a,b,blocked].map(u=>u.damage)).toEqual([1,1,0]);});
 it('Iceberg prevents a minion surfacing from adjacent flooded Rubble',()=>{const g=board(),v=unit(g,'swimmer',1,1,{region:'underwater',submerge:true});Object.assign(g.board[1][1].site!,{name:'Rubble',rubble:true,isWater:true});g.board[2][2].site!.name='Iceberg';expect(moveUnitTo(g,v,1,1,'surface',{sourceUnit:v})).toBe(false);});
 it('Ignited dies without damage on its controller’s end turn; Silence suppresses the trigger and Ward replaces death',()=>{const g=board(),i=unit(g,'Ignited');processIgnitedAtEndOfTurn(g,2);expect(here(g,i)).toBe(true);grantWard(i,1,g);processIgnitedAtEndOfTurn(g,1);expect(wardCount(i)).toBe(0);expect(i.damage).toBe(0);(g as any)._tempSilencedUnits={[i.id]:3};processIgnitedAtEndOfTurn(g,1);expect(here(g,i)).toBe(true);delete (g as any)._tempSilencedUnits;processIgnitedAtEndOfTurn(g,1);expect(here(g,i)).toBe(false);expect(i.damage).toBe(0);});
 it('Impenetrable Copse blocks incoming subsurface projectiles unless its rules are suppressed',()=>{const g=board(),s=g.board[1][1].site!;s.name='Impenetrable Copse';const from={x:0,y:1,region:'underground'} as const,to={x:1,y:1,region:'underground'} as const;expect(projectileBlockedBySite(g,from,to)).toBe(true);expect(projectileBlockedBySite(g,to,to)).toBe(false);Object.assign(s,{_sinterfeeSilenced:true});expect(projectileBlockedBySite(g,from,to)).toBe(false);});
 it('Immolation uses the named caster and selected target in its region, not the surface view',async()=>{const g=board(),c=unit(g,'caster',0,1,{region:'underground'}),v=unit(g,'below',1,2,{region:'underground'}),above=unit(g,'above',1,2);await runSpell(g,1,spell('Immolation'),{kind:'click',x:1,y:2,casterId:c.id,targetRegion:'underground'});expect([v,above].map(u=>u.damage)).toEqual([7,0]);});
 it('Incinerate exempts only the projecting Dragon, not the second allied Dragon here',async()=>{const g=board(),c=unit(g,'caster',0,1),a=unit(g,'D1',3,1,{subTypes:['Dragon']}),b=unit(g,'D2',3,1,{subTypes:['Dragon']}),v=unit(g,'enemy',3,1,{player:2});await withModalQueueForTest(q=>{if(q.kind==='single')q.resolve(b.id);else throw Error(q.title)},()=>runSpell(g,1,spell('Incinerate'),{kind:'click',casterId:c.id,x:3,y:1,targetRegion:'surface'}));expect([a,b,v].map(u=>u.damage)).toEqual([4,0,4]);});
});
