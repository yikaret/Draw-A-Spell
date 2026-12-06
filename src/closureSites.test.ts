import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  activateAnnualFair, applyHoundsAuraForAll, availableMana, beginTurnForTest, commitLookX,
  endTurnForTest, forcePlaceSite, gainMana, grantUnitStealth, grantWard, isMinionDisabledHere,
  isSiteWater, legalSitePlacement, mapRowToCard, moveUnitTo, normalizePoolRows, playUnitFromHand,
  settleTriggeredWork, siegeSiteIfUnopposed, startGameForTest, strikeSiteDirectly, threshold,
  wardCount, withModalQueueForTest, type Artifact, type Card, type Game, type PlayerId, type Site, type Token,
} from './App';

const pool=normalizePoolRows(JSON.parse(readFileSync(new URL('../public/cards.sorcery.pool.json',import.meta.url),'utf8')));
function siteCard(name:string){
  const row=pool.find(row=>row.name===name);if(!row)throw Error(name);
  const card=mapRowToCard(row);if(card?.kind!=='Site')throw Error(name);return card;
}
function world(){
  const av=(id:string):Extract<Card,{kind:'Avatar'}>=>({id,kind:'Avatar',name:'Sorcerer',code:'SORCERER',life:20,power:1,element:'Earth'});
  const g=startGameForTest({avatars:{1:{card:av('one')},2:{card:av('two')}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});
  g.phase='Main';g.turn=1;g.turnNumber=3;g.firstTurnSiteLock={1:false,2:false};return g;
}
function plain(g:Game,x:number,y:number,pid:PlayerId=1,e:Site['elements']=[]){
  const s:Site={id:'site-'+x+'-'+y,type:'Site',controller:pid,name:`Ground ${x},${y}`,elements:e,isWater:e.includes('Water')};
  g.board[y][x].site=s;return s;
}
const enter=(g:Game,name:string,x=1,y=1,pid:PlayerId=1)=>settleTriggeredWork(g,()=>forcePlaceSite(g,pid,x,y,siteCard(name)));
function unit(g:Game,name:string,x:number,y:number,opts:Partial<Token>={}){
  const u:Token={id:name,name,kind:'Token',player:1,x,y,region:'surface',element:'Earth',tapped:false,power:6,damage:0,carrying:[],...opts};g.board[y][x].units.push(u);return u;
}
function globe(g:Game){g.artifacts.push({id:'globe',name:'Magellan Globe',kind:'Artifact',x:0,y:1,owner:1,player:1,region:'surface'} as Artifact);}
const water=(g:Game,x=1,y=1)=>isSiteWater(g,g.board[y][x].site,x,y);
const all={Air:1,Earth:1,Fire:1,Water:1};
const resources=(g:Game,pid:PlayerId)=>{const turn=g.turn;g.turn=pid;const mana=availableMana(g,pid);g.turn=turn;return {mana,threshold:threshold(g,pid)};};

describe('Site closure — affinity and production',()=>{
 it.each([
   ['Active Volcano',{Fire:2},false],['Deep Sea',{Water:2},true],['Fertile Earth',{Earth:2},false],
   ['Mountain Peaks',{Air:2},false],['Aqueduct',{Earth:1,Water:1},true],
 ] as const)('%s grants its printed affinities but exactly one mana',async(name,affinities,wet)=>{
   const g=world();await enter(g,name);expect(resources(g,1)).toEqual({mana:1,threshold:affinities});expect(resources(g,2)).toEqual({mana:0,threshold:{}});expect(water(g)).toBe(wet);
 });
 it.each([['Algae Bloom','Water'],['Autumn Bloom','Earth'],['Desert Bloom','Fire']] as const)('%s provides this turn from the site, not the player',async(name,base)=>{
   const g=world();await enter(g,name);expect(resources(g,1)).toEqual({mana:1,threshold:all});expect(water(g)).toBe(true);
   g.board[1][1].site!.controller=2;expect(threshold(g,1)).toEqual({});expect(threshold(g,2)).toEqual(all);
   const diver=unit(g,'Diver',1,1,{player:2,submerge:true,burrowing:true,region:'underwater'});
   endTurnForTest(g);expect(threshold(g,2)).toEqual({[base]:1});expect(water(g)).toBe(base==='Water');expect(diver.region).toBe(base==='Water'?'underwater':'underground');
 });
 it('Annual Fair can repeatedly buy player affinity without flooding the site, and never gives affinity after a failed payment',async()=>{
   const g=world();await enter(g,'Annual Fair');gainMana(g,1,2);const spend=()=>activateAnnualFair(g,1,1,1);
   await withModalQueueForTest(m=>{if(m.kind!=='single')throw Error(m.title);m.resolve(m.options.find(o=>o.label==='Water')!.value);},async()=>{
     expect(await spend()).toBe(true);expect(await spend()).toBe(true);
   });expect(water(g)).toBe(false);expect(resources(g,1)).toEqual({mana:1,threshold:{Water:2}});
   await withModalQueueForTest(m=>{if(m.kind!=='single')throw Error(m.title);g.board[1][1].site!.controller=2;m.resolve(m.options[0].value);},async()=>expect(await spend()).toBe(false));
   expect(threshold(g,1)).toEqual({Water:2});endTurnForTest(g);expect(threshold(g,1)).toEqual({});
 });
 it.each(['Caerleon-Upon-Usk','Tintagel'])('%s only produces on its current controller’s own back row',async name=>{
   const g=world();await enter(g,name,0,0,2);const a=name==='Tintagel'?{Air:1,Earth:1,Water:1}:{Earth:1,Fire:1,Water:1};
   expect(resources(g,2)).toEqual({mana:1,threshold:a});g.board[0][0].site!.controller=1;expect(resources(g,1)).toEqual({mana:0,threshold:{}});expect(water(g,0,0)).toBe(false);
 });
 it('Avalon provides one mana and four affinities to each player',async()=>{
   const g=world();await enter(g,'Avalon');for(const p of [1,2] as const)expect(resources(g,p)).toEqual({mana:1,threshold:all});
 });
 it('City of Plenty grants its controller two and its opponent one only while Water is met',async()=>{
   const g=world();await enter(g,'City of Plenty');expect(resources(g,1)).toEqual({mana:1,threshold:{}});expect(resources(g,2).mana).toBe(0);
   plain(g,1,0,1,['Water']);expect(resources(g,1)).toEqual({mana:3,threshold:{Water:1}});expect(resources(g,2).mana).toBe(1);
   g.board[0][1].site=null;expect(resources(g,2).mana).toBe(0);
 });
 it('The Colour Out of Space keeps external Abundance and flood when cut off from void',async()=>{
   const g=world();await enter(g,'The Colour Out of Space');expect(resources(g,1)).toEqual({mana:1,threshold:all});
   for(const [x,y] of [[0,1],[1,0],[2,1],[1,2]])plain(g,x,y,2);
   expect(resources(g,1)).toEqual({mana:0,threshold:{}});expect(water(g)).toBe(false);
   const s=g.board[1][1].site!;s.avatarFloodSources={'flood':2};
   g.auras.push({id:'abundance',kind:'Aura',name:'Abundance',player:2,element:'Earth',cost:3,threshold:{},shape:'2x2',anchor:{x:1,y:1},effect:{manaBonusPerSite:1}} as Game['auras'][number]);
   expect(resources(g,1)).toEqual({mana:1,threshold:{Water:1}});expect(water(g)).toBe(true);
 });
 it('The Empyrean needs a friendly nearby Angel or Ward and produces no extra mana',async()=>{
   const g=world();await enter(g,'The Empyrean');plain(g,0,1,2);const angel=unit(g,'Enemy Angel',0,1,{subTypes:['Angel'],player:2});expect(threshold(g,1)).toEqual({});
   angel.player=1;expect(resources(g,1)).toEqual({mana:1,threshold:all});expect(water(g)).toBe(true);angel.player=2;
   const ward=plain(g,1,2,1);grantWard(ward,1,g);expect(resources(g,1)).toEqual({mana:2,threshold:all});ward.controller=2;expect(threshold(g,1)).toEqual({});
   const deep=plain(g,0,2,2,['Water']);unit(g,'Submerged Angel',0,2,{subTypes:['Angel'],region:'underwater',submerge:true});expect(threshold(g,1)).toEqual({});
   g.board[1][1].site!.avatarFloodSources={flood:2};expect(deep.isWater).toBe(true);expect(resources(g,1)).toEqual({mana:1,threshold:all});
 });
});

describe('Site closure — draws, summons, displacement and combat',()=>{
 it.each([['Common Village','Foot Soldier'],['Open Grave','Skeleton'],['Croaking Swamp','Frog']])('%s offers a real choice before paying for its token',async(name,token)=>{
   for(const yes of [false,true]){
     const g=world();let prompts=0;
     await withModalQueueForTest(m=>{if(m.kind!=='confirm')throw Error(m.title);prompts++;expect(m.pid).toBe(1);expect(g.board[1][1].units).toHaveLength(0);expect(resources(g,1).mana).toBe(1);m.resolve(yes);},()=>enter(g,name));
     expect(prompts).toBe(1);expect(resources(g,1).mana).toBe(yes?0:1);expect(g.board[1][1].units.map(u=>u.name)).toEqual(yes?[token]:[]);
   }
 });
 it('Open Grave never charges or summons when the chosen site was replaced while consent was pending',async()=>{
   const g=world();await withModalQueueForTest(m=>{if(m.kind!=='confirm')throw Error(m.title);plain(g,1,1,1);m.resolve(true);},()=>enter(g,'Open Grave'));
   expect(g.board[1][1].units).toEqual([]);expect(availableMana(g,1)).toBe(1);
 });
 it('Tadpole Pool requires three Water including itself and summons three ordinary zero-power submerged Frogs',async()=>{
   for(const ready of [false,true]){
     const g=world();plain(g,0,1,1,ready?['Water','Water']:['Water']);await enter(g,'Tadpole Pool');
     const us=g.board[1][1].units;expect(us).toHaveLength(ready?3:0);expect(new Set(us.map(u=>u.id)).size).toBe(us.length);
     for(const u of us)expect(u).toMatchObject({name:'Frog',player:1,power:0,region:'underwater',submerge:true});
   }
 });
 it('Observatory reorders only available top spells, leaving hand and deeper cards alone',async()=>{
   for(const n of [1,4]){
     const g=world();const spells:Card[]=Array.from({length:n},(_,i)=>({kind:'Spell',id:String(i),name:'Spell '+i,element:'Air',cost:1,threshold:{}}));
     g.decks[1].spellbook=[...spells];await enter(g,'Observatory');const look=(g as any)._lookX;expect(look.cards).toEqual(spells.slice(0,3));expect(g.decks[1].spellbook).toEqual(spells.slice(3));
     look.cards.reverse();commitLookX(g,2);expect((g as any)._lookX).toBe(look);commitLookX(g,1);expect(g.decks[1].spellbook).toEqual([...spells.slice(0,3).reverse(),...spells.slice(3)]);expect(g.handSpells[1]).toEqual([]);
   }
 });
 it('Primordial Spring draws the top three Atlas cards only if still behind after placement',async()=>{
   for(const behind of [true,false]){
     const g=world();plain(g,3,0,2);if(behind)plain(g,3,1,2);
     const deck=['Avalon','Aqueduct','Beacon','Active Volcano'].map(siteCard);g.decks[1].atlas=[...deck];await enter(g,'Primordial Spring');expect(g.handAtlas[1]).toEqual(behind?deck.slice(0,3):[]);expect(g.decks[1].atlas).toEqual(behind?deck.slice(3):deck);
   }
 });
 it('City of Souls lets the attacker choose the recipient on a strike or siege only with Earth affinity',async()=>{
   for(const siege of [true,false])for(const qualified of [true,false]){
     const g=world();if(qualified)plain(g,3,1,2,['Earth']);await enter(g,'City of Souls',1,1,2);
     expect(resources(g,2).mana).toBe(qualified?3:1);const a=unit(g,'Attacker',1,1,{power:2});const b=unit(g,'Selected victim',3,1,{player:2});let offered=0;
     await withModalQueueForTest(m=>{if(m.kind!=='single')throw Error(m.title);expect(m.pid).toBe(1);offered++;m.resolve(m.options.find(o=>o.label.includes(b.name))!.value);},async()=>{
       expect(await (siege?siegeSiteIfUnopposed(g,1,a,1,1,true):strikeSiteDirectly(g,a))).toBe(true);
     });expect(offered).toBe(+qualified);expect(b.damage).toBe(qualified?2:0);expect(g.avatars[2].life).toBe(qualified?20:18);
   }
 });
 it('City of Souls never redirects the CPU’s siege into its own high-power minion',async()=>{
   const g=world();(g as any)._cpuPlayerIds=[1];plain(g,3,1,2,['Earth']);await enter(g,'City of Souls',1,1,2);
   const a=unit(g,'Attacker',1,1,{power:2}),b=unit(g,'Large ally',2,1,{power:9});expect(await siegeSiteIfUnopposed(g,1,a,1,1,true)).toBe(true);
   expect(b.damage).toBe(0);expect(g.avatars[2].life).toBe(18);
 });
 const newMinion=(name:string,rarity:'Ordinary'|'Exceptional'='Ordinary'):Extract<Card,{kind:'Unit'}>=>({id:name,name,kind:'Unit',spellcaster:undefined,element:'Earth',cost:2,threshold:{},power:2,rarity,subTypes:['Mortal']});
 const cast=async(g:Game,c:Extract<Card,{kind:'Unit'}>,x:number,y:number)=>{g.handSpells[1].push(c);(g as any)._pendingUnitMode={pid:1,cardId:c.id,source:'hand',region:'surface'};await playUnitFromHand(g,1,x,y,'surface');return g.board[y][x].units.some(u=>u.name===c.name);};
 it('Town charges one less only for an Exceptional minion actually cast there',async()=>{
   for(const [x,rarity,cost,silenced] of [[1,'Exceptional',1,false],[1,'Ordinary',2,false],[2,'Exceptional',2,false],[1,'Exceptional',2,true]] as const){
     const g=world();await enter(g,'Town');plain(g,2,1);if(silenced)(g.board[1][1].site as any)._sinterfeeSilenced=true;gainMana(g,1,3);const before=availableMana(g,1);
     expect(await cast(g,newMinion('Hired guard',rarity),x,1)).toBe(true);expect(availableMana(g,1)).toBe(before-cost);
   }
 });
 it('Den of Evil waives threshold and saves one mana on the first Evil cast there, not on later copies',async()=>{
   const g=world();await enter(g,'Den of Evil');gainMana(g,1,6);const before=availableMana(g,1);
   const demon=(name:string)=>({...newMinion(name),subTypes:['Demon'],threshold:{Fire:3}} as Extract<Card,{kind:'Unit'}>);
   expect(await cast(g,demon('Crossroads Demon'),1,1)).toBe(true);expect(availableMana(g,1)).toBe(before-1);
   expect(await cast(g,demon('Second Demon'),1,1)).toBe(false);expect(availableMana(g,1)).toBe(before-1);
 });
 it('Undertow offers a normal connected-water step, never diagonal or changing depth',async()=>{
   const g=world();plain(g,2,1,2,['Water']);plain(g,2,2,2,['Water']);plain(g,1,2,2,['Water']);plain(g,4,2,2,['Water']);
   const swimmer=unit(g,'Swimmer',2,1,{player:2,region:'underwater',submerge:true});unit(g,'Isolated',4,2,{player:2});
   let choices=0;await withModalQueueForTest(m=>{if(m.kind!=='single')throw Error(m.title);choices++;expect(m.allowCancel).toBe(false);expect(m.options.map(o=>o.value).sort()).toEqual(['1,1','2,2']);m.resolve('1,1');},()=>enter(g,'Undertow'));
   expect(choices).toBe(1);expect(swimmer).toMatchObject({x:1,y:1,region:'underwater'});
 });
 it('Undertow cannot move a Warded enemy and rejects a destination that dried up during the choice',async()=>{
   for(const warded of [true,false]){
     const g=world();plain(g,2,1,2,['Water']);plain(g,2,2,2,['Water']);const swimmer=unit(g,'Swimmer',2,1,{player:2});
     if(warded)grantWard(swimmer,1,g);let prompts=0;
     await withModalQueueForTest(m=>{if(m.kind!=='single')throw Error(m.title);prompts++;plain(g,2,2,2);m.resolve('2,2');},()=>enter(g,'Undertow'));
     expect(wardCount(swimmer)).toBe(0);expect(prompts).toBe(warded?0:1);expect(swimmer).toMatchObject({x:2,y:1,region:'surface'});
   }
 });
});

describe('Site closure — placement, Genesis and continuous reach',()=>{
 it('Cornerstone can claim an isolated corner only after the opening site obligation',async()=>{
   const g=world(),c=siteCard('Cornerstone');g.firstTurnSiteLock[1]=true;expect(legalSitePlacement(g,1,0,0,c)).toBe(false);
   await enter(g,'Deep Sea',g.avatars[1].x,g.avatars[1].y);expect(legalSitePlacement(g,1,0,0,c)).toBe(true);expect(legalSitePlacement(g,1,0,1,c)).toBe(false);await enter(g,'Cornerstone',0,0);expect(g.board[0][0].site?.controller).toBe(1);
 });
 it.each(['Blessed Village','Blessed Well'])('%s enters with one Ward which shields the site from a targeted desert Genesis',async name=>{
   const g=world();await enter(g,name,1,1,2);const u=unit(g,'Resident',1,1,{player:2});expect(wardCount(g.board[1][1].site)).toBe(1);
   await withModalQueueForTest(m=>{if(m.kind!=='single')throw Error(m.title);m.resolve(m.options.find(o=>o.label.includes(name))!.value);},()=>enter(g,'Vast Desert',2,1));
   expect(u.damage).toBe(0);expect(wardCount(g.board[1][1].site)).toBe(0);
 });
 it('Vast Desert targets a mandatory nearby site, including Rubble across a Globe edge, and only hits its surface minions',async()=>{
   const g=world();globe(g);const s=plain(g,4,1);Object.assign(s,{name:'Rubble',rubble:true,controller:null});const a=unit(g,'Ally',4,1),b=unit(g,'Enemy',4,1,{player:2}),c=unit(g,'Burrower',4,1,{region:'underground'});
   await withModalQueueForTest(m=>{if(m.kind!=='single')throw Error(m.title);expect(m.allowCancel).toBe(false);m.resolve(m.options.find(o=>o.label.includes('Rubble'))!.value);},()=>enter(g,'Vast Desert',0,1));expect([a.damage,b.damage,c.damage]).toEqual([1,1,0]);
 });
 it('Boulevard of Bones summons on the newly played bordering square across a Globe edge, never diagonal',async()=>{
   const g=world();globe(g);await enter(g,'Boulevard of Bones',0,1);await enter(g,'Aqueduct',4,0,2);await enter(g,'Aqueduct',4,1,2);
   expect(g.board[0][4].units).toHaveLength(0);expect(g.board[1][4].units).toEqual([expect.objectContaining({name:'Skeleton',player:1,region:'surface'})]);
 });
 it('Beacon counts occupied sites once, including a Globe neighbor but not subsurface enemies',async()=>{
   const g=world();globe(g);plain(g,4,1,2);plain(g,0,0,2);plain(g,0,2,2);
   unit(g,'group A',4,1,{player:2});unit(g,'group B',4,1,{player:2});unit(g,'enemy here',0,0,{player:2});unit(g,'buried',0,2,{player:2,region:'underground'});
   await enter(g,'Beacon',0,1);expect(resources(g,1).mana).toBe(3);
 });
 it('Brocéliande affects nearby Faeries, Mortals and Beasts in its regions, including a buried Beast across a Globe edge',async()=>{
   const g=world();globe(g);plain(g,4,1,2);plain(g,1,1,2,['Water']);const faerie=unit(g,'Faerie',4,1,{tapped:true,subTypes:['Faerie']});const mortal=unit(g,'Mortal',4,1,{player:2,subTypes:['Mortal']});
   const beast=unit(g,'Buried Beast',4,1,{region:'underground',subTypes:['Beast'],burrowing:true});const fish=unit(g,'Submerged Beast',1,1,{region:'underwater',subTypes:['Beast'],submerge:true});
   await enter(g,'Brocéliande',0,1);expect(faerie.tapped).toBe(false);expect(mortal.tapped).toBe(true);expect(beast.stealth).toBe(true);expect(fish.stealth).not.toBe(true);
 });
 it('Babbling Brook disables later arrivals atop nearby sites through the opposing turn but not underground',async()=>{
   const g=world();globe(g);plain(g,4,1,2);await enter(g,'Babbling Brook',0,1);const a=unit(g,'Late arrival',4,1,{player:2});const b=unit(g,'Buried',4,1,{region:'underground'});
   expect(isMinionDisabledHere(g,a)).toBe(true);expect(isMinionDisabledHere(g,b)).toBe(false);g.turn=2;beginTurnForTest(g);expect(isMinionDisabledHere(g,a)).toBe(true);g.turn=1;beginTurnForTest(g);expect(isMinionDisabledHere(g,a)).toBe(false);
 });
 it('Watchtower permanently strips enemy Stealth on the surface without exposing allies or burrowers',async()=>{
   const g=world();plain(g,2,1);plain(g,3,1);const a=unit(g,'Enemy',2,1,{stealth:true,player:2}),b=unit(g,'Ally',2,1,{stealth:true}),c=unit(g,'Buried',2,1,{stealth:true,player:2,region:'underground'});
   await enter(g,'Watchtower');applyHoundsAuraForAll(g);expect(a.stealth).toBe(false);expect(b.stealth).toBe(true);expect(c.stealth).toBe(true);
   moveUnitTo(g,a,3,1,'surface');expect(a.stealth).toBe(false);expect(grantUnitStealth(g,a)).toBe(true);
 });
});
