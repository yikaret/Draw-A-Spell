import {describe,it,expect} from 'vitest';
import {applyKingOfRealmEffects,applyKingArthurControlLock,applyLandDeedControl,availableMana,moveUnitTo,handleUnitSummoned,killUnitDirect,mapRowToCard,normalizePoolRows,playUnitFromHand,settleTriggeredWork,startGameForTest,strikeDamagePlus,unitThresholdHPPlus,unitAbilityValueNow,withModalQueueForTest,type Artifact,type Card,type Game,type PlayerId,type Token} from './App';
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
const rows=normalizePoolRows(JSON.parse(readFileSync(new URL('../public/cards.sorcery.pool.json',import.meta.url),'utf8')));
function printed(g:Game,name:string,pid:PlayerId,x=1,y=1){
 const c=mapRowToCard(rows.find(r=>r.name===name)!);if(c?.kind!=='Unit')throw Error(name);
 const t=unit(g,name,x,y,{...c,id:pid+'-'+name,kind:'Token',player:pid});(t as any)._srcCard=c;return t;
}
const site=(id:string):Extract<Card,{kind:'Site'}>=>({kind:'Site',name:'Steppe',id,elements:['Earth']});
describe('Phase 06 | monarchs, alternative decks and physical cards',()=>{
 it('the older king wins even if it belongs to P2 and is later in board order; both other-Mortal power grants apply',async()=>{
  const g=board(),older=printed(g,'King of the Realm',2,3,2);await gen(g,older);
  const younger=printed(g,'King of the Realm',1,0,0);await gen(g,younger);
  const mortal=unit(g,'Mortal',1,1,{subTypes:['Mortal'],power:2}),beast=unit(g,'Beast',1,1,{subTypes:['Beast'],power:2});applyKingOfRealmEffects(g);
  expect([older.player,younger.player,mortal.player]).toEqual([2,2,2]);expect(strikeDamagePlus(g,mortal)).toBe(4);expect(unitThresholdHPPlus(g,mortal)).toBe(4);
  expect(strikeDamagePlus(g,older)).toBe((older.power??older.atk??0)+1);expect([beast.player,strikeDamagePlus(g,beast)]).toEqual([1,2]);
  (g as any)._tempSilencedUnits={[older.id]:g.turnNumber};applyKingOfRealmEffects(g);expect([younger.player,mortal.player,strikeDamagePlus(g,mortal)]).toEqual([1,1,3]);
 });
 it('King takes Land Surveyor’s actual Genesis; the physical Surveyor returns to its owner’s cemetery',async()=>{
  const g=board(),king=printed(g,'King of the Realm',2);await gen(g,king);
  const m=printed(g,'Land Surveyor',1);g.decks[1].atlas=[site('p1')];g.decks[2].atlas=[site('p2')];await gen(g,m);
  expect(m.player).toBe(2);expect(g.handAtlas[2].map(c=>c.id)).toEqual(['p2']);expect(g.handAtlas[1]).toHaveLength(0);
  killUnitDirect(g,m);expect(g.cemetery[1].map(c=>c.name)).toContain('Land Surveyor');expect(g.cemetery[2]).toHaveLength(0);
 });
 it('Kettletop draws one site for the last controller, not the physical owner',async()=>{
  const g=board(),u=printed(g,'Kettletop Leprechaun',2);(u as any)._ownerPid=1;
  g.decks[2].atlas=[site('p2')];await settleTriggeredWork(g,()=>killUnitDirect(g,u));
  expect(g.handAtlas[2].map(c=>c.id)).toEqual(['p2']);expect(g.cemetery[1].map(c=>c.name)).toContain(u.name);
 });
 it('King Arthur allows a foreign bearer to keep its borrowed artifact; dropping it gives nobody control',async()=>{
  const g=board(),u=unit(g,'bearer',1,1,{player:2}),a=gear(g,u,'Lance',1),king=printed(g,'King Arthur',1,2,1);await gen(g,king);applyKingArthurControlLock(g);
  expect(a).toMatchObject({carriedBy:u.id,player:1});expect(u.carrying).toContain(a.id);
  a.carriedBy=null;u.carrying=[];applyKingArthurControlLock(g);expect(a.player).toBeNull();
 });
 it('King’s Council locks a split between both decks before any draw and counts an oversized ally only once',async()=>{
  const g=board(),a=unit(g,'Unique A'),b=unit(g,'Unique B');for(const t of [a,b]) (t as any)._srcCard.rarity='Unique';g.board[2][1].units.push(a);unit(g,'common');
  g.decks[1].atlas=[site('land')];g.decks[1].spellbook=[spell('magic')];
  await withModalQueueForTest(q=>{if(q.kind!=='single')throw Error(q.title);expect(q.options.map(o=>o.value)).toEqual([0,1,2]);expect(g.handSpells[1].length+g.handAtlas[1].length).toBe(0);q.resolve(1);},()=>runSpell(g,1,spell("King's Council"),{kind:'immediate'}));
  expect([g.handAtlas[1][0]?.id,g.handSpells[1][0]?.id]).toEqual(['land','magic']);
 });
 it('Kingdom of Agartha permits the other player to cast an ordinary minion underground, but loses its grant below three Earth',async()=>{
  const g=board();g.turn=2;g.board[1][0].site!.name='Kingdom of Agartha';g.board[1][4].site!.controller=2;
  const c=card('Ordinary visitor',{cost:0});g.handSpells[2]=[c];(g as any)._pendingUnitMode={pid:2,cardId:c.id,source:'hand'};
  await withModalQueueForTest(q=>{if(q.kind==='single')q.resolve(q.options.find(o=>/underground/i.test(String(o.value)))?.value??q.options[0].value);else throw Error(q.title);},()=>playUnitFromHand(g,2,4,1,'underground'));
  const t=g.board[1][4].units.find(u=>u.name===c.name)!;expect(t,g.log.slice(0,6).join(';')).toBeDefined();expect(t.region).toBe('underground');expect(unitAbilityValueNow(g,t,'burrowing')).toBe(1);
  for(const cell of g.board.flat())if(cell.site)cell.site.elements=[];expect(unitAbilityValueNow(g,t,'burrowing')).toBe(0);expect((t as Token).burrowing).not.toBe(true);moveUnitTo(g,unit(g,'walker',2,2),3,2,'surface');expect(g.cemetery[2].some(u=>u.id===c.id)).toBe(true);
 });
 it('Lady Iseult returns a physical allied minion across a connected edge, not a minion in another region',()=>{
  const g=board();printed(g,'Lady Iseult',1,0,1);g.artifacts.push({id:'globe',kind:'Artifact',name:'Magellan Globe',owner:1,player:1,x:2,y:2,region:'surface'});
  const t=unit(g,'edge',4,1),below=unit(g,'lower',4,1,{region:'underground'});killUnitDirect(g,t);killUnitDirect(g,below);
  expect(g.handSpells[1].map(c=>c.name)).toContain('edge');expect(g.cemetery[1].map(c=>c.name)).toContain('lower');
 });
 it('Lake Afanc’s catalog card enters with Lethal and Submerge; Silence removes both abilities',async()=>{
  const g=board(),u=printed(g,'Lake Afanc',1);await gen(g,u);for(const kw of ['lethal','submerge'] as const)expect(unitAbilityValueNow(g,u,kw)).toBe(1);
  (g as any)._tempSilencedUnits={[u.id]:g.turnNumber};for(const kw of ['lethal','submerge'] as const)expect(unitAbilityValueNow(g,u,kw)).toBe(0);
 });
});
