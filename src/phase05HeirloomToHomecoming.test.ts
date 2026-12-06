import {it,expect} from 'vitest';
import {strikeDamagePlus,unitThresholdHPPlus,syncInfusionFactoryAutomata} from './App';
import {activateHomecoming,availableMana,damageUnit,grantWard,legalSitePlacement,moveUnitTo,onArtifactConjured,placeSite,playUnitFromHand,returnUnitToOwnerHand,settleTriggeredWork,startGameForTest,syncHemogolemAutomata,tapAvatarForSite,unitAbilityValueNow,withModalQueueForTest,type Card,type Game,type Token,type Artifact} from './App';
const avatar=(id:string):Extract<Card,{kind:'Avatar'}>=>({id,name:'Sorcerer',kind:'Avatar',element:'Air',life:20,power:1,code:'SORCERER'});
function board(){
 const g=startGameForTest({avatars:{1:{card:avatar('a')},2:{card:avatar('b')}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});
 g.turn=1;g.turnNumber=3;g.phase='Main';g.firstTurnSiteLock={1:false,2:false};
 g.board.forEach((row,y)=>row.forEach((c,x)=>{c.site={id:'site'+x+'-'+y,name:'Plain',type:'Site',controller:1,elements:['Earth'],isWater:false};}));return g;
}
let n=0;
function minion(g:Game,name:string,x:number,y:number,props:Partial<Token>={}):Token{
 const u:Token={id:'m'+ ++n,name,kind:'Token',x,y,region:'surface',player:1,power:5,element:'Earth',damage:0,tapped:false,carrying:[],...props};g.board[y][x].units.push(u);return u;
}
const siteCard=(id:string,name:string,rarity:'Elite'|'Unique'|'Ordinary'):Extract<Card,{kind:'Site'}>=>({id,name,kind:'Site',elements:[],rarity});
it('Heirloom Lost can replace remote enemy Roots, banishing the original physical card without destruction or a void',async()=>{
 const g=board(),old=siteCard('original','Roots of Yggdrasil','Unique'),incoming=siteCard('heir','Heirloom Lost','Elite');
 for(const row of g.board)for(const c of row)c.site!.controller=2;
 const target=g.board[0][4].site!;Object.assign(target,{name:old.name,rarity:'Unique',controller:2,_srcCard:old,_ownerPid:1});
 const occupants=[minion(g,'Guest',4,0),minion(g,'Host',4,0,{player:2})];g.handAtlas[1]=[incoming];
 expect(legalSitePlacement(g,1,4,0,incoming)).toBe(true);
 expect(legalSitePlacement(g,1,0,0,incoming)).toBe(false);
 g.firstTurnSiteLock[1]=true;expect(legalSitePlacement(g,1,4,0,incoming)).toBe(false);g.firstTurnSiteLock[1]=false;
 tapAvatarForSite(g,1);await settleTriggeredWork(g,()=>placeSite(g,1,4,0));
 expect(g.board[0][4].site).toMatchObject({name:'Heirloom Lost',controller:2,_ownerPid:1,_srcCard:{id:incoming.id}});
 expect(g.banished[1].map(c=>c.id)).toEqual([old.id]);expect(g.banished[2]).toHaveLength(0);
 expect(g.board[0][4].units).toEqual(occupants);expect(g.board[2][0].site?.rubble).toBeFalsy();expect(g.cemetery[1]).toHaveLength(0);
});
it('Heirloom Lost can instead be played to a normal adjacent void under its own controller',async()=>{
 const g=board(),incoming=siteCard('heir','Heirloom Lost','Elite');g.board[2][2].site=null;g.handAtlas[1]=[incoming];
 tapAvatarForSite(g,1);await settleTriggeredWork(g,()=>placeSite(g,1,2,2));
 expect(g.board[2][2]).toMatchObject({site:{controller:1,name:'Heirloom Lost'}});expect(g.banished[1]).toHaveLength(0);
});
it('Hellmouth grants effective Burrowing to either player across connected edges, not through a regional boundary or an immutable card',()=>{
 const g=board(),s=g.board[1][0].site!;s.name='Hellmouth';const evil=minion(g,'Brute',4,1,{subTypes:['Demon'],player:2}),water=minion(g,'Water Monster',4,2,{region:'underwater',subTypes:['Monster']});
 const good=minion(g,'Mortal',0,1,{subTypes:['Mortal']}),monks=minion(g,'Monks of Kobalsa',0,2,{subTypes:['Demon']}),outside=minion(g,'Void Demon',0,0,{region:'void',subTypes:['Demon']});
 g.board[0][0].site=null;g.board[2][4].site!.isWater=true;g.board[2][4].site!.elements=['Water'];
 const bur=(u:Token)=>unitAbilityValueNow(g,u,'burrowing');expect(bur(evil)).toBe(0);
 g.artifacts.push({id:'globe',name:'Magellan Globe',kind:'Artifact',x:2,y:1,region:'surface',player:1,owner:1});(g as any)._tempSilencedUnits={[evil.id]:99};
 expect(bur(evil)).toBe(1);expect([water,good,monks,outside].map(bur)).toEqual([0,0,0,0]);
 Object.assign(s,{elements:['Water'],isWater:true});expect(bur(water)).toBe(1);(s as any)._sinterfeeSilenced=true;expect(bur(evil)).toBe(0);
});
it('Hellmouth allows an actual evil spell from hand to be summoned underground across the Globe; removing the grant kills it there',async()=>{
 const g=board(),s=g.board[1][0].site!;s.name='Hellmouth';g.artifacts.push({id:'globe',kind:'Artifact',name:'Magellan Globe',x:1,y:1,region:'surface',owner:1,player:1});
 const card:Extract<Card,{kind:'Unit'}>={id:'hell-minion',kind:'Unit',name:'Test Demon',power:3,cost:0,threshold:{},element:'Fire',subTypes:['Demon'],spellcaster:undefined};g.handSpells[1]=[card];
 (g as any)._pendingUnitMode={pid:1,cardId:card.id};await withModalQueueForTest(m=>{if(m.kind==='single')m.resolve(m.options.find(o=>/underground/i.test(String(o.value)))?.value??m.options[0].value);else throw Error(m.title);},()=>playUnitFromHand(g,1,4,1,'underground'));
 const summoned=g.board[1][4].units.find(u=>u.name===card.name);expect(summoned,g.log.slice(0,8).join(';')).toBeDefined();expect(summoned!.region).toBe('underground');
 expect(g.handSpells[1]).toHaveLength(0);(s as any)._sinterfeeSilenced=true;
 // A real movement refreshes all ongoing site grants and runs regional survival.
 const other=minion(g,'Walker',2,2);moveUnitTo(g,other,3,2,'surface');
 expect(g.board[1][4].units.some(u=>u.id===summoned!.id)).toBe(false);expect(g.cemetery[1].some(c=>c.id===card.id)).toBe(true);
});
function hemo(g:Game){
 const physical:Card={kind:'ArtifactCard',id:'physical-hemo',name:'Hemogolem',cost:4,isAutomaton:true,subTypes:['Automaton']};
 const art:Artifact={kind:'Artifact',id:'artifact',name:'Hemogolem',x:2,y:2,owner:2,player:1,region:'surface',cost:4};(art as any)._srcCard=physical;
 g.artifacts.push(art);g.board[2][2].artifacts.push(art);onArtifactConjured(g,art);
 const body=g.board[2][2].units.find(u=>u.name===art.name) as Token;expect(body).toBeDefined();return {physical,art,body};
}
it('Hemogolem conjures one 4/4 body, keeps damage and tap when moving, and sends only the original artifact to its physical owner on death',async()=>{
 const g=board(),{physical,art,body}=hemo(g);expect(body.power).toBe(4);expect(body.element).toBeUndefined();
 damageUnit(g,body,1);body.tapped=true;expect(moveUnitTo(g,body,1,2,'surface')).toBe(true);syncHemogolemAutomata(g);
 expect(g.board[2][1].units).toContain(body);expect([body.damage,body.tapped,art.x,art.y]).toEqual([1,true,1,2]);
 expect(g.board[2][2].artifacts).not.toContain(art);expect(syncHemogolemAutomata(g)).toBe(false);
 await settleTriggeredWork(g,()=>damageUnit(g,body,3));syncHemogolemAutomata(g);
 expect(g.artifacts).not.toContain(art);expect(g.board.flat().flatMap(c=>c.units).some(u=>u.name===art.name)).toBe(false);
 expect(g.cemetery[2].map(c=>[c.id,c.kind])).toEqual([[physical.id,'ArtifactCard']]);expect(g.cemetery[1]).toHaveLength(0);
});
it('Infusion Factory changes Hemogolem to two power, without losing its existing body or granting a second card',()=>{
 const g=board(),{art,body}=hemo(g);g.board[2][3].site!.name='Infusion Factory';syncInfusionFactoryAutomata(g);
 expect([strikeDamagePlus(g,body),unitThresholdHPPlus(g,body)]).toEqual([2,2]);
 expect(g.board[2][2].units.filter(u=>u.name.includes('Hemogolem'))).toEqual([body]);damageUnit(g,body,1);
 art.x=0;syncHemogolemAutomata(g);expect(g.board[2][0].units).toContain(body);expect(body.damage).toBe(1);expect(strikeDamagePlus(g,body)).toBe(4);
});
it('Hemogolem returns to hand as its original artifact, never recreating a second minion',()=>{
 const g=board(),{physical,body}=hemo(g);expect(returnUnitToOwnerHand(g,body)).toBe(true);
 expect(g.handSpells[2].map(c=>c.id)).toContain(physical.id);expect(syncHemogolemAutomata(g)).toBe(false);expect(g.artifacts).toHaveLength(0);expect(g.cemetery[2]).toHaveLength(0);
});
it('Hemogolem heals only the actual strike damage to avatars and minions and shares only damage that gets through prevention',()=>{
 const g=board(),{body}=hemo(g),av=g.avatars[1],enemy=g.avatars[2],victim=minion(g,'Victim',1,2,{player:2});av.life=10;enemy.name='Ironclad';
 const strike=(u:Token|typeof av,n:number)=>damageUnit(g,u,n,{sourceUnit:body,isRangedStrike:false,isDamage:true});
 strike(enemy,3);expect([enemy.life,av.life]).toEqual([19,11]);strike(victim,2);expect(av.life).toBe(13);
 grantWard(body,1,g);damageUnit(g,body,2,{isDamage:true});expect([body.damage,av.life]).toEqual([0,13]);
 damageUnit(g,body,1,{isDamage:true});expect([body.damage,av.life]).toEqual([1,12]);
 (g as any)._tempSilencedUnits={[body.id]:99};strike(victim,1);damageUnit(g,body,1);expect(av.life).toBe(12);
});
it('Homecoming belongs to the acting minion: obey readiness, protections and regions, allow an occupied void, and do not double pay',()=>{
 const g=board(),u=minion(g,'Worker',1,1,{summonedThisTurn:true});g.auras.push({kind:'Aura',name:'Homecoming',id:'home',player:2,shape:'2x2',anchor:{x:1,y:1},element:'Earth',threshold:{Earth:2},cost:3});
 const before=availableMana(g,1);
 expect(activateHomecoming(g,1,u)).toBe(false);u.summonedThisTurn=false;expect(activateHomecoming(g,2,u)).toBe(false);u.region='underground';expect(activateHomecoming(g,1,u)).toBe(false);
 u.region='surface';(u as any)._slumberingDisabled=true;expect(activateHomecoming(g,1,u)).toBe(false);delete (u as any)._slumberingDisabled;
 expect(activateHomecoming(g,1,minion(g,'Monks of Kobalsa',2,2))).toBe(false);
 (g as any)._tempSilencedUnits={[u.id]:99};const stale=structuredClone(u);
 expect(activateHomecoming(g,1,u)).toBe(true);expect(activateHomecoming(g,1,stale)).toBe(false);
 expect(availableMana(g,1)).toBe(before+1);g.board[2][1].site=null;const v=minion(g,'Void Worker',1,2,{region:'void',voidwalk:true});
 expect(activateHomecoming(g,1,v)).toBe(true);expect(v.tapped).toBe(true);
});
