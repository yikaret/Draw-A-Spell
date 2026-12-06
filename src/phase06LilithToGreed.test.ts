import {describe,it,expect} from 'vitest';
import {availableMana,canSummonHere,dropArtifacts,endTurnForTest,enforceLordOfFearDefense,forcePlaceSite,killUnitDirect,placeSite,playUnitFromHand,tapAvatarForSite,
  resolveMoveAndAttack,settleTriggeredWork,startGameForTest,strikeSiteDirectly,withLiveGameProviderForTest,withModalQueueForTest,
  type Card,type Game,type PlayerId,type Region,type Token,type Artifact} from './App';
type UC=Extract<Card,{kind:'Unit'}>;
const spell=(name:string,id=name):UC=>({id,name,kind:'Unit',power:3,cost:0,element:'Earth',threshold:{},spellcaster:false});
const av=(id:string):Extract<Card,{kind:'Avatar'}>=>({id,kind:'Avatar',name:'Sorcerer',code:'SORCERER',element:'Earth',power:1,life:20});
const land=(name:string,id=name):Extract<Card,{kind:'Site'}>=>({id,kind:'Site',name,elements:['Earth']});
function world(){
 const g=startGameForTest({avatars:{1:{card:av('A')},2:{card:av('B')}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});
 g.turn=1;g.phase='Main';g.turnNumber=5;g.firstTurnSiteLock={1:false,2:false};
 for(const [y,row] of g.board.entries())for(const [x,c] of row.entries())c.site={id:'s'+x+y,type:'Site',name:'Valley',controller:y>1?1:2,elements:['Earth'],isWater:false};
 return g;
}
function add(g:Game,name:string,pid:PlayerId=1,x=1,y=2,region:Region='surface',id=name):Token{
 const t:Token={id,kind:'Token',name,player:pid,element:'Earth',power:3,tapped:false,carrying:[],x,y,region};
 Object.assign(t,{_srcCard:spell(name,id),_ownerPid:pid});g.board[y][x].units.push(t);return t;
}
function gear(g:Game,id:string,bearer?:Token):Artifact{
 const a:Artifact={id,kind:'Artifact',name:id,owner:1,player:1,x:bearer?.x??2,y:bearer?.y??2,region:'surface',carriedBy:bearer?.id??null};
 g.artifacts.push(a);if(bearer)bearer.carrying.push(id);else g.board[a.y][a.x].artifacts.push(a);return a;
}
type Q=Parameters<Parameters<typeof withModalQueueForTest>[0]>[0];
const finish=(g:Game,choose:(r:Q)=>void=r=>{throw Error(r.title);})=>
 withLiveGameProviderForTest(g,()=>withModalQueueForTest(choose,()=>settleTriggeredWork(g,()=>endTurnForTest(g))));
describe('Phase 6: Lilith through Lord of Greed',()=>{
 it('Lilith summons the real opposing top minion here under her control; no same-End trigger, and ownership survives death',async()=>{
   const g=world(),l=add(g,'Lilith',1,0,1),enemyTop=spell('Infernal Legion','stolen');
   g.decks[2].spellbook=[enemyTop,spell('Unrevealed')];
   await finish(g);
   const stolen=g.board[l.y][l.x].units.find(u=>u.name==='Infernal Legion') as Token;
   expect(stolen).toMatchObject({player:1,region:l.region,_ownerPid:2,_srcCard:{id:'stolen'}});
   expect(l.damage??0).toBe(0);expect(g.decks[2].spellbook.map(c=>c.name)).toEqual(['Unrevealed']);
   killUnitDirect(g,stolen);expect(g.cemetery[2].map(c=>c.id)).toContain('stolen');expect(g.cemetery[1].map(c=>c.id)).not.toContain('stolen');
 });
 it('Lilith puts a non-minion at the bottom and a silenced second copy does not take the new top',async()=>{
   const g=world();add(g,'Lilith');const two=add(g,'Lilith',1,2,3,'surface','two');(g as any)._tempSilencedUnits={[two.id]:g.turnNumber};
   const magic:Card={id:'magic',name:'Spell',kind:'Spell',cost:3,element:'Air',threshold:{}};
   g.decks[2].spellbook=[magic,spell('Next')];await finish(g);expect(g.decks[2].spellbook.map(c=>c.id)).toEqual(['Next','magic']);
 });
 it('regularly cast, first-turn Locusts make a tapped token on an enemy site; two parents next turn produce only one more',async()=>{
   const g=world(),c={...spell('Locusts of Illyria','printed'),airborne:true};g.handSpells[1]=[c];
   (g as any)._pendingUnitMode={pid:1,cardId:c.id,region:'surface',source:'hand'};await playUnitFromHand(g,1,1,2,'surface');
   const swarm=()=>g.board.flat().flatMap(c=>c.units).filter(u=>u.name==='Locusts of Illyria') as Token[];
   expect(swarm()).toHaveLength(1);let prompts=0;
   const choose=(r:Q)=>{if(r.kind!=='single')throw Error(r.title);expect(r.allowCancel).toBe(false);
     if(r.title==='Locusts of Illyria'){expect(g.turn).toBe(1);const choice=r.options.find(o=>o.value==='1,1')??r.options[0];r.resolve(choice.value);prompts++;}
     else if(r.title==='End phase minion effects')r.resolve(r.options[0].value);else throw Error(r.title);
   };
   await finish(g,choose);expect(prompts).toBe(1);expect(swarm()).toHaveLength(2);
   const token=swarm().find(t=>t!==swarm()[0]&&(t as any)._tokenCard)??swarm().find(t=>(t as any)._tokenCard)!;
   expect(token).toMatchObject({tapped:true,x:1,y:1});expect((token as any)._srcCard.id).not.toBe(c.id);
   g.turn=1;g.phase='Main';g.turnNumber=7;await finish(g,choose);expect(prompts).toBe(2);expect(swarm()).toHaveLength(3);
   killUnitDirect(g,token);expect(g.cemetery[1].some(card=>card.name===c.name)).toBe(false);
 });
 it('Lord of Greed must choose an artifact, including a stealth ally’s, but cannot take its own or a Monument',async()=>{
   const g=world(),lord=add(g,'Lord of Greed'),bearer=add(g,'Hidden ally',1,4,0);bearer.stealth=true;
   const wanted=gear(g,'wanted',bearer);gear(g,'own',lord);gear(g,'ground');gear(g,'monument').isMonument=true;
   await finish(g,r=>{if(r.kind!=='single')throw Error(r.title);expect(g.turn).toBe(1);expect(r.title).toBe('Lord of Greed');
     expect(r.allowCancel).toBe(false);expect(r.options.map(o=>o.value).sort()).toEqual(['ground','wanted']);r.resolve('wanted');});
   expect(g.turn).toBe(2);expect(wanted.carriedBy).toBe(lord.id);expect(lord.carrying).toEqual(['own','wanted']);expect(bearer.carrying).toEqual([]);
 });
 it('Lord of Fear applies after another ally attacks, including a site; silence and the opposing Lord do not restrict their allies',()=>{
   const g=world(),lord=add(g,'Lord of Fear'),atk=add(g,'Attacker'),target=add(g,'Original',2),def=add(g,'Defender',2);
   expect(enforceLordOfFearDefense(g,atk,target,[def])).toEqual([target]);expect(enforceLordOfFearDefense(g,atk,undefined,[def])).toEqual([]);
   expect(enforceLordOfFearDefense(g,atk,target,[target,def])).toEqual([target,def]);
   expect(enforceLordOfFearDefense(g,atk,target,[target])).toEqual([target]);
   (g as any)._tempSilencedUnits={[lord.id]:g.turnNumber};add(g,'Lord of Fear',2,3,0,'surface','other-lord');
   expect(enforceLordOfFearDefense(g,atk,target,[def])).toEqual([def]);
 });
 it('Lord of Greed cannot drop while he has the ability; once silenced his normal Drop action succeeds',async()=>{
   const g=world(),lord=add(g,'Lord of Greed'),item=gear(g,'Treasure',lord);
   await dropArtifacts(g,1,lord.id);expect(item.carriedBy).toBe(lord.id);
   (g as any)._tempSilencedUnits={[lord.id]:g.turnNumber};
   await withModalQueueForTest(r=>{if(r.kind!=='multi')throw Error(r.title);r.resolve([0]);},()=>dropArtifacts(g,1,lord.id));
   expect(item.carriedBy).toBeNull();expect(lord.carrying).toEqual([]);
 });
 it.each(['play','effect'] as const)('a silenced Lone Tower enters by %s without its separate Genesis mana',async mode=>{
   const g=world(),tower={...land('Lone Tower'),siteGenesis:'TOWER_SINGLETON' as const};
   g.board[2][1].site=null;g.board[2][0].site!.name='Smokestacks of Gnaak';
   const before=availableMana(g,1);
   if(mode==='play'){g.handAtlas[1]=[tower];tapAvatarForSite(g,1);await placeSite(g,1,1,2);}
   else await forcePlaceSite(g,1,1,2,tower);
   expect((g.board[2][1].site as Game['board'][number][number]['site'])?.name).toBe('Lone Tower');
   expect(availableMana(g,1)-before).toBe(1);expect(g.log.some(l=>l.includes('lone tower grants'))).toBe(false);
 });
 it('Lord of Destruction kills other minions on both levels of a struck site and sends the site to its owner, without damage',async()=>{
   const g=world(),lord=add(g,'Lord of Destruction',1,0,0),surface=add(g,'Other ally',1,0,0),
     below=add(g,'Tufted Turtles',2,0,0,'underground'),away=add(g,'Neighbour',2,1,0);
   below.burrowing=true;g.board[0][0].site!.controller=2;Object.assign(g.board[0][0].site!,{_srcCard:land('Valley','original-site')});
   await strikeSiteDirectly(g,lord);expect(g.board[0][0].site?.name).toBe('Rubble');
   expect(g.cemetery[2].map(c=>c.id)).toEqual(expect.arrayContaining(['original-site',below.id]));
   expect(g.board[0][0].units).not.toContain(surface);expect(g.board[0][0].units).toContain(lord);expect(g.board[0][1].units).toContain(away);
   expect(g.log.some(l=>l.includes('shells'))).toBe(false);
 });
 it('striking a minion does not collapse the site or kill bystanders',async()=>{
   const g=world(),lord=add(g,'Lord of Destruction',1,1,1),victim=add(g,'Victim',2,1,1),bystander=add(g,'Ally',1,1,1);
   victim.tapped=true;g.board[1][1].site!.controller=1;
   await withLiveGameProviderForTest(g,()=>withModalQueueForTest(r=>{
     if(r.kind==='single')r.resolve(r.options[0].value);else if(r.kind==='multi')r.resolve([]);else if(r.kind==='confirm')r.resolve(true);
   },()=>resolveMoveAndAttack(g,1,lord.id,{x:1,y:1,region:'surface'},{quickAttack:true,preferredTargetUnitId:victim.id})));
   expect(g.log.some(l=>l.includes('Lord of Destruction deals')&&l.includes('Victim')),g.log.join('\n')).toBe(true);
   expect(g.board[1][1].site?.name).toBe('Valley');expect(g.board[1][1].units).toContain(bystander);
 });
 it('Lookout privately lists both hand types, not decks, and the public log contains no card identities',async()=>{
   const g=world();g.handAtlas[2]=[land('Secret land')];g.handSpells[2]=[spell('Secret spell')];g.decks[2].spellbook=[spell('Unseen deck')];
   let prompted=false;
   await withModalQueueForTest(r=>{if(r.kind!=='single')throw Error(r.title);expect(r.title).toBe('Lookout');
     expect(String(r.message)).toContain('Secret land');expect(String(r.message)).toContain('Secret spell');expect(String(r.message)).not.toContain('Unseen deck');
     prompted=true;r.resolve('ok');},()=>settleTriggeredWork(g,()=>forcePlaceSite(g,1,0,0,land('Lookout'))));
   expect(prompted).toBe(true);expect(g.log.join(' ')).not.toMatch(/Secret (land|spell)/);
 });
 it('Lone Wolf sees an ally across a Magellan-wrapped edge but not in another region',()=>{
   const g=world(),wolf=spell('Lone Wolf'),at=add(g,'Border ally',1,4,1);
   expect(canSummonHere(g,1,0,1,'surface',wolf)).toBe(true);gear(g,'Magellan Globe');
   expect(canSummonHere(g,1,0,1,'surface',wolf)).toBe(false);at.region='underground';
   expect(canSummonHere(g,1,0,1,'surface',wolf)).toBe(true);
 });
});
