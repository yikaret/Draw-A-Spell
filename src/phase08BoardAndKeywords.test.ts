import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {startGameForTest,handleUnitSummoned,grantWard,wardCount,withModalQueueForTest,mapRowToCard,normalizePoolRows,killUnitDirect,applyHoundsAuraForAll,enforcePiedPiperControl,processOrmInfestorAtEndOfTurn,resolveUnitEntryKeywordAbilities,unitAbilityValueNow,isMinionDisabledHere,unitIsSilenced,strikeDamagePlus,unitThresholdHPPlus,canSummonHere,moveUnitTo,type Game,type Token,type Card} from './App';
import {runSpell} from './abilities/spells';
type U=Extract<Card,{kind:'Unit'}>;
const rows=normalizePoolRows(JSON.parse(readFileSync(new URL('../public/cards.sorcery.pool.json',import.meta.url),'utf8')));
function physical(name:string){const row=rows.find(r=>r.name===name),c=row&&mapRowToCard(row);if(!c)throw Error(name);return c;}
const av=(id:string):Extract<Card,{kind:'Avatar'}>=>({id,kind:'Avatar',name:'Sorcerer',code:'SORCERER',element:'Earth',power:1,life:20});
function board(){const g=startGameForTest({avatars:{1:{card:av('a')},2:{card:av('b')}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});g.phase='Main';g.turn=1;g.turnNumber=3;g.firstTurnSiteLock={1:false,2:false};
 for(const [y,row] of g.board.entries())for(const [x,c] of row.entries())c.site={id:`s${x}:${y}`,type:'Site',name:'Plain',controller:1,isWater:false,elements:['Earth']};return g;}
function unit(g:Game,name:string,x=1,y=1,plus:Partial<Token>={}){const c=physical(name) as U,t={...c,_srcCard:c,id:'u-'+name+'-'+Math.random(),name,x,y,region:'surface',kind:'Token',player:1,damage:0,carrying:[],tapped:false,summonedThisTurn:false,...plus} as Token;g.board[y][x].units.push(t);return t;}
const spell=(name:string)=>physical(name) as Extract<Card,{kind:'Spell'}>;
const all=(g:Game)=>g.board.flat().flatMap(c=>c.units);
describe('Phase 8 | printed abilities and active board-state regressions',()=>{
 const keywords:Record<string,Record<string,number>>={"Nommo Monitor":{"submerge":1,"voidwalk":1},"Noxious Corpse":{"lethal":1},"Ophanim":{"airborne":1,"movementPlus":1,"voidwalk":1,"ward":1},"Paladins of Bazia":{"spellcaster":1,"ward":1},"Palliburrie Bats":{"airborne":1,"burrowing":1},"Peregrine Apparition":{"airborne":1,"movementPlus":3,"voidwalk":1},"Petrosian Cavalry":{"charge":1},"Pit Vipers":{"burrowing":1,"lethal":1},"Plague Rat":{"lethal":1},"Plumed Pegasus":{"airborne":1},"Porcupine Pufferfish":{"lethal":1,"submerge":1},"Purple Knight":{"lance":1}};
 it.each(Object.entries(keywords))('%s has its live printed keywords, marks or equipment', (name,expected)=>{
   const g=board(),u=unit(g,name); resolveUnitEntryKeywordAbilities(g,u,physical(name) as U);
   for(const [key,n] of Object.entries(expected))expect(key==='ward'?wardCount(u):key==='lance'?g.artifacts.filter(a=>a.name==='Lance'&&a.carriedBy===u.id).length:key==='spellcaster'?Number(u.spellcaster):unitAbilityValueNow(g,u,key as Parameters<typeof unitAbilityValueNow>[2]),key).toBe(n);
 });
 it('Onslaught protects late allies and adds power to the Avatar; underlying disable and silence return after expiry',async()=>{
   const g=board();await runSpell(g,1,spell('Onslaught'),{kind:'immediate'});
   const u=unit(g,'Ogre Goons'),enemy=unit(g,'Ogre Goons',0,0,{player:2});(u as any)._slumberingDisabled=true;(u as any)._jackPermanentSilence=true;
   expect([strikeDamagePlus(g,u),unitThresholdHPPlus(g,u),strikeDamagePlus(g,g.avatars[1]),unitAbilityValueNow(g,u,'charge'),isMinionDisabledHere(g,u),unitIsSilenced(g,u),strikeDamagePlus(g,enemy)]).toEqual([4,4,2,1,false,false,3]);
   g.turnNumber++;expect([strikeDamagePlus(g,u),unitAbilityValueNow(g,u,'charge'),isMinionDisabledHere(g,u),unitIsSilenced(g,u)]).toEqual([3,0,true,true]);
 });
 it('Powerwish sacrifices once per physical body to its owner, bypasses Ward; Deathrite Skeleton survives',async()=>{
   const g=board(),u=unit(g,'Noisome Twosome'),e=unit(g,'Penitent Knight',0,0,{player:2});
   (u as any)._ownerPid=2;grantWard(e,1,g);const a=g.avatars[1].power,b=g.avatars[2].power;
   await runSpell(g,1,spell('Powerwish'),{kind:'immediate'});
   expect([g.avatars[1].power,g.avatars[2].power]).toEqual([a+1,b+1]);
   expect(all(g).filter(u=>u.name==='Skeleton')).toHaveLength(1);expect(g.banished[2]).toHaveLength(0);
   expect(g.cemetery[2].map(c=>c.name)).toEqual(expect.arrayContaining(['Noisome Twosome','Penitent Knight']));
 });
 it('Piper: newest controller wins despite reversed grid order; suppressing that Piper releases control to the earlier one',async()=>{
   const g=board(),victim=unit(g,'Ogre Goons',0,1,{player:1,atk:1,def:1}),a=unit(g,'Pied Piper of Hameln',4,3,{player:1});
   await handleUnitSummoned(g,1,a,physical(a.name) as U);const b=unit(g,a.name,0,0,{player:2});await handleUnitSummoned(g,2,b,physical(b.name) as U);
   enforcePiedPiperControl(g);expect(victim.player).toBe(2);enforcePiedPiperControl(g);expect(victim.player).toBe(2);
   (b as any)._jackPermanentSilence=true;enforcePiedPiperControl(g);expect(victim.player).toBe(1);
 });
 it('Old Mortimer returns the physical Site to its owner when a Ward prevents the kill; the visitor stays',async()=>{
   const g=board(),c=g.board[1][1],site=physical("Old Mortimer's Den");
   Object.assign(c.site!,{name:site.name,_srcCard:site,_ownerPid:2,controller:1});const u=unit(g,'Ophanim');resolveUnitEntryKeywordAbilities(g,u,physical(u.name) as U);expect(wardCount(u)).toBe(1);
   await handleUnitSummoned(g,1,u,physical(u.name) as U);
   expect([c.site?.rubble,c.site?.controller,wardCount(u),c.units.includes(u)]).toEqual([true,null,0,true]);expect(g.handAtlas[2]).toContain(site);
   expect(g.cemetery[1]).not.toContain(site);
 });
 it('Ominous Owl allows casting a Burrowing card below an enemy site but not non-cast summoning or a suppressed Owl',()=>{
   const g=board(),u=unit(g,'Ominous Owl'),site=g.board[1][1].site!,c=physical('Pit Vipers') as U;site.controller=2;
   expect([canSummonHere(g,1,1,1,'surface',c,{casting:true}),canSummonHere(g,1,1,1,'underground',c,{casting:true}),canSummonHere(g,1,1,1,'surface',c)]).toEqual([true,true,false]);
   (u as any)._slumberingDisabled=true;expect(canSummonHere(g,1,1,1,'surface',c,{casting:true})).toBe(false);
 });
 it('Pebbled Paths includes its own site, and Charge returns when the ongoing effect ends',()=>{
   const g=board(),u=unit(g,'Petrosian Cavalry');const site=g.board[1][1].site!;site.name='Pebbled Paths';expect(unitAbilityValueNow(g,u,'charge')).toBe(0);
   site.name='Plain';expect(unitAbilityValueNow(g,u,'charge')).toBe(1);
 });
 it('Bailiff: enemy royalty counts; a non-royal card containing king within a word does not',()=>{
   const g=board(),u=unit(g,'Overbearing Bailiff',1,3),other=unit(g,'Ogre Goons',0,2,{player:2});applyHoundsAuraForAll(g);const full=strikeDamagePlus(g,u);
   other.name='King Arthur';applyHoundsAuraForAll(g);expect(strikeDamagePlus(g,u)).toBe(full-7);
   other.name='Walking Dead';applyHoundsAuraForAll(g);expect(strikeDamagePlus(g,u)).toBe(full);
 });
 it('Orm heals even at uncontrolled Rubble and skips a disabled source',()=>{
   const g=board(),u=unit(g,'Orm Infestor');Object.assign(g.board[1][1].site!,{rubble:true,controller:null});g.avatars[1].life=10;
   processOrmInfestorAtEndOfTurn(g,1);expect(g.avatars[1].life).toBe(11);(u as any)._slumberingDisabled=true;
   processOrmInfestorAtEndOfTurn(g,1);expect(g.avatars[1].life).toBe(11);
 });
 it('Pendragon Banner buffs its controller’s nearby Avatar and minion, not its card owner; an enemy here turns it off',()=>{
   const g=board(),a=g.avatars[1],u=unit(g,'Ogre Goons',a.x,a.y);
   g.artifacts.push({id:'banner',name:'Pendragon Banner',kind:'Artifact',owner:2,player:1,carriedBy:u.id,x:u.x,y:u.y,region:'surface'});u.carrying.push('banner');applyHoundsAuraForAll(g);
   expect([strikeDamagePlus(g,a),strikeDamagePlus(g,u)]).toEqual([2,4]);
   unit(g,'Plumed Pegasus',u.x,u.y,{player:2});applyHoundsAuraForAll(g);expect([strikeDamagePlus(g,a),strikeDamagePlus(g,u)]).toEqual([1,3]);
 });
});
