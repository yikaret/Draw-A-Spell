import {describe,it,expect} from 'vitest';
import {activateHemogoblet,addBearerArtifactActions,availableMana,grantWard,handleUnitSummoned,isMinionDisabledHere,killUnitDirect,mapRowToCard,processHellstarAtTurnStart,resolveHighlandSearch,settleTriggeredWork,startGameForTest,throwHolyWater,unitAbilityValueNow,wardCount,withModalQueueForTest,type Artifact,type Card,type Game,type PlayerId,type Token} from './App';
import {readFileSync} from 'node:fs';
import {normalizePoolRows} from './App';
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
describe('Phase 05 | printed location grids, physical cards, and costs',()=>{
 it('Hellstar uses 7/5/3 on other units once per location, never across a region or on the enemy turn',()=>{
  const g=board(),star=unit(g,'Hellstar'),center=unit(g,'center'),edge=unit(g,'edge',1,2),corner=unit(g,'corner',0,0),under=unit(g,'under',1,1,{region:'underground'});processHellstarAtTurnStart(g,2);expect(center.damage).toBe(0);
  processHellstarAtTurnStart(g,1);expect([star,center,edge,corner,under].map(u=>u.damage)).toEqual([0,7,5,3,0]);(g as any)._tempSilencedUnits={[star.id]:5};processHellstarAtTurnStart(g,1);expect(center.damage).toBe(7);
 });
 it('Holy Nova centers on a Warded ally in its own region: 3/2/1, enemies only',async()=>{
  const g=board(),ally=unit(g,'ally',1,1,{region:'underground'});grantWard(ally,1,g);
  const victims=[[1,1],[2,1],[2,2]].map(([x,y],i)=>unit(g,'e'+i,x,y,{region:'underground',player:2}));
  const above=unit(g,'above',1,1,{player:2});
  await runSpell(g,1,spell('Holy Nova'),{kind:'immediate',casterId:g.avatars[1].id,holyNovaWard:{kind:'unit',id:ally.id}});
  expect(victims.map(u=>u.damage)).toEqual([3,2,1]);expect(wardCount(ally)).toBe(0);expect((above.damage??0)+(ally.damage??0)).toBe(0);
 });
 it('Hellfire destroys a subsurface minion without damaging it, breaks a Ward, burns surface minions and skips void',async()=>{
  const g=board(),buried=unit(g,'Tufted Turtles',1,1,{region:'underground'}),warded=unit(g,'warded',0,1,{region:'underground'}),surface=unit(g,'surface'),v=unit(g,'void',4,3,{region:'void',voidwalk:true});g.board[3][4].site=null;grantWard(warded,1,g);
  await runSpell(g,1,spell('Hellfire'),{kind:'immediate'});expect(here(g,buried)).toBe(false);expect(buried.damage).toBe(0);expect(here(g,warded)).toBe(true);expect(wardCount(warded)).toBe(0);expect(surface.damage).toBe(2);expect(here(g,v)).toBe(true);
 });
 it('Heat Ray hits a chosen origin enemy, skips Stealth, hits an ally further along, and stops at void',async()=>{
  const g=board(),a=unit(g,'shooter',0,1,{spellcaster:true}),enemy=unit(g,'origin',0,1,{player:2}),hidden=unit(g,'hidden',1,1,{stealth:true}),ally=unit(g,'ally',2,1),safe=unit(g,'safe',4,1,{player:2});g.board[1][3].site=null;
  await runSpell(g,1,spell('Heat Ray'),{kind:'immediate',casterId:a.id,declaredDirection:'E'});expect([a,enemy,hidden,ally,safe].map(u=>u.damage)).toEqual([0,2,0,2,0]);
 });
 it('Helpful Hob untaps a colocated ally instead of a diagonal ally',async()=>{const g=board(),h=unit(g,'Helpful Hob'),t=unit(g,'same',1,1,{tapped:true}),d=unit(g,'diagonal',2,2,{tapped:true});await gen(g,h);expect([t.tapped,d.tapped]).toEqual([false,true]);});
 it('Heretics of Seth can take a nearby Avatar Ward',async()=>{const g=board(),a=g.avatars[2];const t=unit(g,'Heretics of Seth',a.x,a.y);grantWard(a,1,g);await gen(g,t);expect([wardCount(a),wardCount(t)]).toEqual([0,1]);});
 it('Hemogoblet sacrifices a warded minion, storing its power for the controller instead of the owner',async()=>{const g=board(),b=unit(g,'bearer'),art=gear(g,b,'Hemogoblet',2);grantWard(b,1,g);
  const actions:Parameters<typeof addBearerArtifactActions>[3]=[];addBearerArtifactActions(g,b,1,actions,()=>{});actions.find(a=>a.label.includes('Fill'))!.onClick();await new Promise<void>(r=>setImmediate(r));expect(here(g,b)).toBe(false);expect((art as any)._hemogobletPower).toBe(12);
 });
 it.each([true,false])('Highland Falconer: a cost-2 Beast from hand; optional book search = %s',async search=>{const g=board(),falconer=unit(g,'Highland Falconer'),bird=card('bird',{airborne:true,cost:2,subTypes:['Beast']});g.handSpells[1]=[bird];g.decks[1].spellbook=[spell('Miss')];
  await withModalQueueForTest(q=>{if(q.kind==='single'){q.resolve(bird.id);return;} if(q.kind!=='confirm')throw Error(q.title);q.resolve(String(q.message).includes('Also')?search:true);},()=>resolveHighlandSearch(g,1,falconer,falconer.name));
  expect(g.handSpells[1]).toHaveLength(0);expect(g.board[1][1].units.find(u=>u.name==='bird')).toBeTruthy();expect(g.log.some(l=>l==='Highland Falconer shuffles the spellbook.')).toBe(search);
 });
 it('Princess may fail to find even the only eligible artifact in a private deck',async()=>{const g=board(),p=unit(g,'Highland Princess');g.decks[1].spellbook=[{id:'r',name:'Relic',kind:'ArtifactCard',cost:1}];await withModalQueueForTest(q=>{if(q.kind!=='single')throw Error(q.title);q.resolve(null);},()=>resolveHighlandSearch(g,1,p,p.name));expect(g.decks[1].spellbook[0].id).toBe('r');expect(g.handSpells[1]).toHaveLength(0);expect(g.log).toContain('Highland Princess shuffles the spellbook.');});
 it('Hemogoblet cannot empty twice or pay the physical owner of a stolen goblet',async()=>{const g=board(),b=unit(g,'bearer'),v=unit(g,'victim',1,1,{power:4}),a=gear(g,b,'Hemogoblet',2);
   await withModalQueueForTest(q=>{if(q.kind==='single')q.resolve(v.id);},()=>activateHemogoblet(g,1,b.id,a.id));expect(here(g,v)).toBe(false);expect(await activateHemogoblet(g,1,b.id,a.id)).toBeNull();g.turnNumber+=2;const mana=availableMana(g,1),other=availableMana(g,2);await withModalQueueForTest(q=>{if(q.kind==='single')q.resolve('mana');},()=>activateHemogoblet(g,1,b.id,a.id));expect(availableMana(g,1)).toBe(mana+4);expect(availableMana(g,2)).toBe(other);
 });
 it('Princess shuffles even if the deck contains no qualifying artifact',async()=>{const g=board(),p=unit(g,'Highland Princess');g.decks[1].spellbook=[spell('miss')];await resolveHighlandSearch(g,1,p,p.name);expect(g.log).toContain('Highland Princess shuffles the spellbook.');expect(g.handSpells[1]).toHaveLength(0);});
 it('Hollow One: silence suppresses its restriction; a Beast death across regions does not wake it',()=>{const g=board(),h=unit(g,'Hollow One');expect(isMinionDisabledHere(g,h)).toBe(true);(g as any)._tempSilencedUnits={[h.id]:5};expect(isMinionDisabledHere(g,h)).toBe(false);delete (g as any)._tempSilencedUnits;killUnitDirect(g,unit(g,'below',1,1,{region:'underground',subTypes:['Beast']}));expect(isMinionDisabledHere(g,h)).toBe(true);killUnitDirect(g,unit(g,'near',0,0,{subTypes:['Mortal']}));expect(isMinionDisabledHere(g,h)).toBe(false);});
 it('Holy Water hits the enemy in its starting location and is sacrificed, with no zero-damage event',async()=>{const g=board(),b=unit(g,'bearer'),a=gear(g,b,'Holy Water'),enemy=unit(g,'enemy',1,1,{player:2});await withModalQueueForTest(q=>{if(q.kind==='single')q.resolve('N');else throw Error(q.title);},()=>throwHolyWater(g,b));expect(g.artifacts.includes(a)).toBe(false);expect(b.tapped).toBe(true);expect(wardCount(enemy)).toBe(1);});
 it.each(['Hellhounds','Highland Clansmen','Holy Warrior'])('%s uses its actual catalog printing on entry',async name=>{
  const g=board(),rows=normalizePoolRows(JSON.parse(readFileSync(new URL('../public/cards.sorcery.pool.json',import.meta.url),'utf8'))),c=mapRowToCard(rows.find(r=>r.name===name)!);
  if(!c||c.kind!=='Unit')throw Error(name);
  const t=unit(g,name,1,1,{power:c.power,atk:c.atk,def:c.def,charge:c.charge,subTypes:c.subTypes});(t as any)._srcCard=c;await gen(g,t);
  if(name==='Holy Warrior')expect(wardCount(t)).toBe(1);
  else if(name==='Highland Clansmen')expect(unitAbilityValueNow(g,t,'charge')).toBe(1);
  else {expect(c.subTypes).toContain('Demon');expect(c.cost).toBe(3);expect(t.power??t.atk).toBe(3);}
 });
 it('Hemogoblin locks both life totals at Genesis and lowers them again at Deathrite',async()=>{const g=board(),h=unit(g,'Hemogoblin');g.avatars[1].life=12;g.avatars[2].life=14;await gen(g,h);expect([(g.avatars[1] as any)._maxLife,(g.avatars[2] as any)._maxLife]).toEqual([12,14]);g.avatars[2].life=5;killUnitDirect(g,h);expect((g.avatars[2] as any)._maxLife).toBe(5);});
 it('a printed damage grid crosses a connected edge',()=>{const g=board();g.artifacts.push({id:'globe',kind:'Artifact',name:'Magellan Globe',owner:1,player:1,x:0,y:0,region:'surface'});unit(g,'Hellstar',0,1);const wrapped=unit(g,'edge',4,1);processHellstarAtTurnStart(g,1);expect(wrapped.damage).toBe(5);});
 it('Nanurluk reads its own grave under Bureau without spending mana or moving a physical card',()=>{const g=board();g.board[0][0].site!.name='Bureau of Occult Control';const b=unit(g,'Nanurluk',1,1,{charge:true});const before=availableMana(g,1);g.cemetery[2]=[card('Brown Bears')];expect(unitAbilityValueNow(g,b,'charge')).toBe(0);g.cemetery[1]=[card('Brown Bears')];expect(unitAbilityValueNow(g,b,'charge')).toBe(1);expect(g.cemetery[1][0].id).toBe('Brown Bears');expect(availableMana(g,1)).toBe(before);});
});
