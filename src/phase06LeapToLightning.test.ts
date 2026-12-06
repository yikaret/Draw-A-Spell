import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {startGameForTest,handleUnitSummoned,settleTriggeredWork,grantWard,wardCount,withModalQueueForTest,mapRowToCard,normalizePoolRows,threshold,placeSite,tapAvatarForSite,type Unit,type Token,type Game,type Card} from './App';
import {runSpell} from './abilities/spells';
const av=(id:string):Extract<Card,{kind:'Avatar'}>=>({id,kind:'Avatar',name:'Sorcerer',code:'SORCERER',element:'Earth',power:1,life:20});
function board(){const g=startGameForTest({avatars:{1:{card:av('a')},2:{card:av('b')}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});g.phase='Main';g.turn=1;g.turnNumber=3;g.firstTurnSiteLock={1:false,2:false};
 for(const [y,row] of g.board.entries())for(const [x,c] of row.entries())c.site={id:`s${x}:${y}`,type:'Site',name:'Plain',controller:1,isWater:false,elements:['Earth']};return g;}
const card=(name:string,plus:Partial<Extract<Card,{kind:'Unit'}>>={}):Extract<Card,{kind:'Unit'}>=>({name,id:name,kind:'Unit',element:'Earth',power:12,cost:1,threshold:{},spellcaster:false,...plus});
function unit(g:Game,name:string,x=1,y=1,plus:Partial<Token>={}){const c=card(name),t={...c,_srcCard:c,id:'u-'+name,name,x,y,region:'surface',kind:'Token',player:1,damage:0,carrying:[],tapped:false,summonedThisTurn:false,...plus} as Token;g.board[y][x].units.push(t);return t;}
const spell=(name:string):Extract<Card,{kind:'Spell'}>=>({name,id:name,kind:'Spell',cost:1,threshold:{},element:'Fire'});
describe('Phase 6 | Leap Attack through Lightning Bolt',()=>{
 it('Leap Attack can stay, select an Avatar, strike a Stealthed enemy and another enemy without counterstrikes',async()=>{
   const g=board(),a=g.avatars[1],b=unit(g,'Stealthed',a.x,a.y,{player:2,stealth:true}),c=unit(g,'Second',a.x,a.y,{player:2});const before=a.life;
   await withModalQueueForTest(q=>{if(q.kind!=='single')throw Error(q.title);q.resolve('stay');},()=>runSpell(g,1,spell('Leap Attack'),{kind:'immediate'}));
   expect([b.damage,c.damage,a.life]).toEqual([1,1,before]);
 });
 it('Leap Attack uses the ally’s legal steps, does not demand an extra tap and can strike an enemy Avatar',async()=>{
   const g=board(),v=g.avatars[2],u=unit(g,'Leaper',v.x,v.y+1,{summonedThisTurn:true,tapped:true,power:2});
   await withModalQueueForTest(q=>{if(q.kind!=='single')throw Error(q.title);
     if(q.message==='Choose an ally to strike.')q.resolve(u.id);
     else {expect(q.options.map(o=>o.value)).not.toContain((v.x-1)+','+v.y+',surface');q.resolve(v.x+','+v.y+',surface');}
   },()=>runSpell(g,1,spell('Leap Attack'),{kind:'immediate'}));expect([u.x,u.y,u.tapped,v.life]).toEqual([v.x,v.y,true,18]);
 });
 it.each([false,true])('Led Astray can choose none, or just a Ward-marked Avatar at the targeted location (move=%s)',async move=>{
   const g=board(),av=g.avatars[2],x=av.x,y=av.y,b=unit(g,'Unchosen',x,y,{player:2});grantWard(av,1,g);
   await withModalQueueForTest(q=>{if(q.kind==='multi'){expect(q.options.map(o=>o.value)).toContain(av.id);q.resolve(move?[av.id]:[]);}
      else if(q.kind==='single')q.resolve((x-1)+','+y+',surface');},()=>runSpell(g,1,spell('Led Astray'),{kind:'click',x,y,targetRegion:'surface',casterId:g.avatars[1].id}));
   expect([av.x,av.y,b.x,b.y,wardCount(av)]).toEqual([x-(move?1:0),y,x,y,1]);
 });
 it('Led Astray rejects a different regional target and does not drag an immobile minion',async()=>{
   const g=board(),u=unit(g,'Rooted',1,1,{player:2,immobile:true});
   expect(await runSpell(g,1,spell('Led Astray'),{kind:'click',x:1,y:1,targetRegion:'underground',casterId:g.avatars[1].id})).toBe(false);
   await withModalQueueForTest(q=>{if(q.kind==='multi')q.resolve([u.id]);else throw Error(q.title);},()=>runSpell(g,1,spell('Led Astray'),{kind:'click',x:1,y:1,targetRegion:'surface'}));
   expect([u.x,u.y]).toEqual([1,1]);
 });
 it('Lesser Blood Demon causes life loss through armor and Ward; at Death’s Door it cannot deliver a Death Blow',async()=>{
   const g=board(),av=g.avatars[1];av.name='Ironclad';grantWard(av,1,g);const u=unit(g,'Lesser Blood Demon');
   await settleTriggeredWork(g,()=>handleUnitSummoned(g,1,u,(u as any)._srcCard));expect([av.life,wardCount(av)]).toEqual([18,1]);
   av.life=0;av.deathsDoor=true;const u2=unit(g,'Lesser Blood Demon',0,1,{id:'second'});await settleTriggeredWork(g,()=>handleUnitSummoned(g,1,u2,(u2 as any)._srcCard));expect(g.winner).toBeFalsy();
 });
 it('Lifewish heals to actual maximum, never revives Death’s Door or erases its protection',async()=>{
   const g=board(),a=g.avatars[1],b=g.avatars[2];a.life=2;(a as any)._maxLife=9;b.life=0;b.deathsDoor=true;g.protectedDD={1:false,2:true};
   await runSpell(g,1,spell('Lifewish'),{kind:'immediate'});expect([a.life,b.life,b.deathsDoor,g.protectedDD[2]]).toEqual([9,0,true,true]);
 });
 it('Lighthouse enters as a normal Air/Water site with no extra Genesis effect',async()=>{
   const g=board(),rows=normalizePoolRows(JSON.parse(readFileSync(new URL('../public/cards.sorcery.pool.json',import.meta.url),'utf8')));
   const c=mapRowToCard(rows.find(row=>row.name==='Lighthouse')!);if(c?.kind!=='Site')throw Error('Lighthouse must be a Site');expect(c.elements).toEqual(expect.arrayContaining(['Air','Water']));
   const av=g.avatars[1];g.board[av.y][av.x].site=null;g.handAtlas[1].push(c);tapAvatarForSite(g,1);await placeSite(g,1,av.x,av.y);expect(g.board[av.y][av.x].site?.name).toBe(c.name);expect(threshold(g,1)).toEqual(expect.objectContaining({Air:1,Water:1}));
 });
});
