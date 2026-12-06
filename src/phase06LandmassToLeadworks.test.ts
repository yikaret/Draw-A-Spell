import {describe,it,expect} from 'vitest';
import {damageUnit,forcePlaceSite,runPlacedSiteGenesisForTest,settleTriggeredWork,siteAbilitiesSuppressedAt,startGameForTest,swapSitesForLandslide,withModalQueueForTest,grantWard,wardCount,type Card,type Game,type Token} from './App';
import {runSpell} from './abilities/spells';
const av=(id:string):Extract<Card,{kind:'Avatar'}>=>({id,kind:'Avatar',name:'Sorcerer',code:'SORCERER',element:'Earth',power:1,life:20});
function board(){const g=startGameForTest({avatars:{1:{card:av('a')},2:{card:av('b')}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});g.phase='Main';g.turn=1;g.turnNumber=3;g.firstTurnSiteLock={1:false,2:false};
 for(const [y,row] of g.board.entries())for(const [x,c] of row.entries())c.site={id:`s${x}:${y}`,type:'Site',name:'Plain',controller:1,isWater:false,elements:['Earth']};return g;}
const card=(name:string,plus:Partial<Extract<Card,{kind:'Unit'}>>={}):Extract<Card,{kind:'Unit'}>=>({name,id:name,kind:'Unit',element:'Earth',power:12,cost:1,threshold:{},spellcaster:false,...plus});
function unit(g:Game,name:string,x=1,y=1,plus:Partial<Token>={}){const c=card(name),t={...c,_srcCard:c,id:'u-'+name,name,x,y,region:'surface',kind:'Token',player:1,damage:0,carrying:[],tapped:false,summonedThisTurn:false,...plus} as Token;g.board[y][x].units.push(t);return t;}
const spell=(name:string):Extract<Card,{kind:'Spell'}>=>({name,id:name,kind:'Spell',cost:1,threshold:{},element:'Fire'});

const site=(name:string,elements:Extract<Card,{kind:'Site'}>['elements']=[]):Extract<Card,{kind:'Site'}>=>({id:name,kind:'Site',name,elements});
describe('Phase 06 | Landmass to Leadworks',()=>{
 it.each([true,false])('Landmass draws first, then may play an already held zero-affinity land without tapping: %s',async play=>{
   const g=board(),land=site('Mirror Realm'),water=site('Stream',['Water']),other=site('Village');
   g.handAtlas[1]=[other];g.decks[1].atlas=[water];g.board[2][1].site=null;
   await withModalQueueForTest(q=>{if(q.kind!=='single')throw Error(q.title);
     if(q.title.includes('Choose a Tile'))q.resolve({x:1,y:2});else{expect(q.options.map(o=>o.value)).toEqual([other.id]);q.resolve(play?other.id:null);}
   },()=>runSpell(g,1,spell('Landmass'),{kind:'immediate'}));
   expect(g.handAtlas[1].some(c=>c.id===water.id)).toBe(true);expect((g.board[2][1].site as import('./App').Site|null)?.name).toBe(play?other.name:undefined);
   expect(g.avatars[1].tapped).toBe(false);expect(land.elements).toEqual([]);});
 it('Landslide swaps the two sites and their occupants, never a diagonal or an immovable Bedrock',()=>{const g=board(),t=unit(g,'traveler',1,1),s=g.board[1][1].site!.id;expect(swapSitesForLandslide(g,1,1,2,2)).toBe(false);g.board[1][2].site!.name='Bedrock';expect(swapSitesForLandslide(g,1,1,2,1)).toBe(false);expect(swapSitesForLandslide(g,1,1,1,0)).toBe(true);expect(t.y).toBe(0);expect(g.board[0][1].site?.id).toBe(s);});
 it('Lash untaps a protected survivor without erasing its previous actions; enemy Ward negates both instructions',async()=>{
  const g=board(),c=unit(g,'caster',0,1),a=unit(g,'Lava Salamander',1,1,{tapped:true,interactedThisTurn:true}),e=unit(g,'warded',0,0,{player:2,tapped:true});grantWard(e,1,g);
  await runSpell(g,1,spell('Lash'),{kind:'click',casterId:c.id,x:1,y:1,targetRegion:'surface'});expect([a.damage,a.tapped,a.interactedThisTurn]).toEqual([0,false,true]);
  await runSpell(g,1,spell('Lash'),{kind:'click',casterId:c.id,x:0,y:0,targetRegion:'surface'});expect(e.tapped).toBe(true);expect(e.damage).toBe(0);expect(wardCount(e)).toBe(0);
 });
 it('Lava Flow uses the printed 5 / 4 / 2 over sites, not a projectile or an unlimited line',async()=>{
  const g=board(),c=unit(g,'caster',0,1),a=unit(g,'origin',0,1),b=unit(g,'below',1,1,{region:'underground'}),d=unit(g,'rubble',2,1),far=unit(g,'far',3,1);
  Object.assign(g.board[1][1].site!,{name:'Impenetrable Copse'});Object.assign(g.board[1][2].site!,{name:'Rubble',rubble:true});
  await runSpell(g,1,spell('Lava Flow'),{kind:'immediate',casterId:c.id,declaredDirection:'E'});
  expect([c,a,b,d,far].map(u=>u.damage)).toEqual([0,5,4,2,0]);});
 it('Lava Flow skips a void, and casts from the void do not have a source site',async()=>{
  const g=board(),c=unit(g,'caster',0,1),v=unit(g,'void',1,1,{region:'void',voidwalk:true}),d=unit(g,'far site',2,1);
  g.board[1][1].site=null;await runSpell(g,1,spell('Lava Flow'),{kind:'immediate',casterId:c.id,declaredDirection:'E'});
  expect([v,d].map(u=>u.damage)).toEqual([0,2]);await runSpell(g,1,spell('Lava Flow'),{kind:'immediate',casterId:v.id,declaredDirection:'E'});expect(d.damage).toBe(2);});
 it('surface Lava Salamander may cast Searing Truth on a player; an enemy Ward prevents even the draws',async()=>{
  const g=board(),c=unit(g,'Lava Salamander',0,1),a=g.avatars[2];g.decks[2].spellbook=[spell('A'),{...spell('B'),cost:3}];grantWard(a,1,g);
  const cast=()=>withModalQueueForTest(q=>{if(q.kind==='single')q.resolve(2);},()=>runSpell(g,1,spell('Searing Truth'),{kind:'immediate',casterId:c.id}));
  await cast();expect(g.decks[2].spellbook).toHaveLength(2);expect(wardCount(a)).toBe(0);await cast();expect(a.life).toBe(17);expect(g.handSpells[2]).toHaveLength(2);
 });
 it('Lava Salamander stops Fire Magic, but not a Fire source already in the realm or any spell while silenced',()=>{
  const g=board(),s=unit(g,'Lava Salamander'),a=unit(g,'Dragon',1,1,{element:'Fire'});
  damageUnit(g,s,2,{sourceMagic:true,sourceElement:'Fire',isDamage:true});expect(s.damage).toBe(0);
  damageUnit(g,s,2,{sourceUnit:a,sourceElement:'Fire',isDamage:true});expect(s.damage).toBe(2);
  (g as any)._tempSilencedUnits={[s.id]:3};damageUnit(g,s,2,{sourceMagic:true,sourceElement:'Fire',isDamage:true});expect(s.damage).toBe(4);});
 it('Leadworks follows its physical site when relocated, silencing new neighbors instead of the original area',async()=>{
  const g=board(),s=g.board[1][0].site!;s.name='Leadworks';await settleTriggeredWork(g,()=>{runPlacedSiteGenesisForTest(g,1,0,1,site('Leadworks'));});
  expect(siteAbilitiesSuppressedAt(g,1,1)).toBe(true);expect(siteAbilitiesSuppressedAt(g,4,1)).toBe(false);
  [g.board[1][0].site,g.board[1][4].site]=[g.board[1][4].site,g.board[1][0].site];
  expect(siteAbilitiesSuppressedAt(g,1,1)).toBe(false);expect(siteAbilitiesSuppressedAt(g,3,1)).toBe(true);});
});
