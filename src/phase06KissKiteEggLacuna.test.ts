import {describe,it,expect} from 'vitest';
import {startGameForTest,afterRangedStrike,shootProjectile,resolveLacunaGenesis,handleUnitSummoned,settleTriggeredWork,resolveMoveAndAttack,grantWard,wardCount,withModalQueueForTest,setArtifactCarrier,onArtifactConjured,finishKoscheiTurn,destroyArtifact,damageUnit,type Token,type Game,type Card,type Artifact} from './App';
import {runSpell} from './abilities/spells';
const av=(id:string):Extract<Card,{kind:'Avatar'}>=>({id,kind:'Avatar',name:'Sorcerer',code:'SORCERER',element:'Earth',power:1,life:20});
function board(){const g=startGameForTest({avatars:{1:{card:av('a')},2:{card:av('b')}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});g.phase='Main';g.turn=1;g.turnNumber=3;g.firstTurnSiteLock={1:false,2:false};
 for(const [y,row] of g.board.entries())for(const [x,c] of row.entries())c.site={id:`s${x}:${y}`,type:'Site',name:'Plain',controller:1,isWater:false,elements:['Earth']};return g;}
const card=(name:string,plus:Partial<Extract<Card,{kind:'Unit'}>>={}):Extract<Card,{kind:'Unit'}>=>({name,id:name,kind:'Unit',element:'Earth',power:12,cost:1,threshold:{},spellcaster:false,...plus});
function unit(g:Game,name:string,x=1,y=1,plus:Partial<Token>={}){const c=card(name),t={...c,_srcCard:c,id:'u-'+name,name,x,y,region:'surface',kind:'Token',player:1,damage:0,carrying:[],tapped:false,summonedThisTurn:false,...plus} as Token;g.board[y][x].units.push(t);return t;}
const spell=(name:string):Extract<Card,{kind:'Spell'}>=>({name,id:name,kind:'Spell',cost:1,threshold:{},element:'Fire'});
const egg=(g:Game,id:string,carriedBy:string|null):Artifact=>{const a:Artifact={id,kind:'Artifact',name:"Koschei's Egg",player:1,owner:1,x:2,y:3,region:'surface',carriedBy};g.artifacts.push(a);return a;};
describe('Phase 6 | Kiss, Kite, Koschei and Lacuna',()=>{
 it.each([true,false])('Kiss only draws for a declared attack against the branded Avatar, and only forbids defense for that target (brand attacked: %s)',async branded=>{
   const g=board(),av=g.avatars[2],s=unit(g,'Striker',av.x,av.y+1,{power:0,atk:0}),min=unit(g,'Other target',av.x,av.y,{player:2}),def=unit(g,'Defender',av.x-1,av.y,{player:2});
   g.decks[1].atlas.push({kind:'Site',id:'reward',name:'Valley',elements:['Earth']});const target=branded?av:min;
   expect(await runSpell(g,1,spell('Kiss of Judas'),{kind:'click',x:4,y:3})).toBe(false);
   expect(await runSpell(g,1,spell('Kiss of Judas'),{kind:'click',x:av.x,y:av.y,declaredUnitTargets:[av.id]})).toBe(true);
   damageUnit(g,av,1,{sourceMagic:true,isDamage:true,sourceUnit:s});expect(g.handAtlas[1]).toHaveLength(0);
   const prompts:string[]=[];
   await withModalQueueForTest(q=>{prompts.push(q.title);if(q.kind==='confirm')q.resolve(q.title!=='Defend');if(q.kind==='single')q.resolve(q.title.includes('Draw a Card')?1:q.options[0].value);if(q.kind==='multi')q.resolve([]);},
     ()=>resolveMoveAndAttack(g,1,s.id,{x:av.x,y:av.y,region:'surface'},{preferredTargetUnitId:target.id}));
   expect(g.handAtlas[1].map(c=>c.id)).toEqual(branded?['reward']:[]);expect(prompts.includes('Defend')).toBe(!branded);expect(def.tapped).toBe(false);
 });
 it('Kiss keeps simultaneous casters’ brands distinct, breaks a ward instead of branding, and never substitutes an avatar on an empty square',async()=>{
   const g=board(),v=g.avatars[1];grantWard(v,1,g);const p={kind:'click' as const,x:v.x,y:v.y,declaredUnitTargets:[v.id]};
   await runSpell(g,2,spell('Kiss of Judas'),p);expect(wardCount(v)).toBe(0);expect((g as any)._kissBrands).toBeUndefined();
   await runSpell(g,1,spell('Kiss of Judas'),p);await runSpell(g,2,spell('Kiss of Judas'),p);expect((g as any)._kissBrands.map((b:any)=>b.caster)).toEqual([1,2]);
 });
 it('Kite Archer can decline or take a legal Airborne diagonal after a ranged strike; it may not move when immobile or silenced',async()=>{
   for(const picked of [null,'2,2,surface']){const g=board(),u=unit(g,'Kite Archer',1,1,{ranged:1,airborne:true,power:2}),v=unit(g,'Foe',1,0,{player:2});let calls=0;
   await withModalQueueForTest(q=>{if(q.kind!=='single')throw Error(q.title);calls++;expect(q.options.map(o=>o.value)).toContain('2,2,surface');q.resolve(picked);},()=>shootProjectile(g,1,u.id,'N'));
   expect(calls).toBe(1);expect([v.damage,u.x,u.y]).toEqual([2,picked?2:1,picked?2:1]);
   (g as any)._tempSilencedUnits={[u.id]:g.turnNumber};await withModalQueueForTest(q=>{throw Error(q.title);},()=>afterRangedStrike(g,u));
   }
 });
 it('a grounded Egg cannot activate on later pickup; a Genesis-bound soul survives a Death Blow after dropping the Egg but loses on departure',()=>{
   const g=board(),a=g.avatars[1],ground=egg(g,'ground',null);onArtifactConjured(g,ground);setArtifactCarrier(g,ground,a.id);onArtifactConjured(g,ground);expect((ground as any)._koscheiOwner).toBeUndefined();
   const bound=egg(g,'soul',a.id);onArtifactConjured(g,bound);expect((bound as any)._koscheiOwner).toBe(1);setArtifactCarrier(g,bound,null);
   a.life=0;a.deathsDoor=true;g.protectedDD={1:false,2:false};damageUnit(g,a,1,{sourceUnit:g.avatars[2],isRangedStrike:false});expect(g.winner).toBeFalsy();
   destroyArtifact(g,ground,{destination:'banished'});expect(g.winner).toBeFalsy();destroyArtifact(g,bound,{destination:'banished'});expect(g.winner).toBe(2);
 });
 it('an Egg loses after the third own turn ends, not on an opponent turn or a second visit to an end-of-turn checkpoint',()=>{
   const g=board(),bound=egg(g,'soul',g.avatars[1].id);onArtifactConjured(g,bound);
   for(let i=0;i<5;i++){g.turnNumber=3+i;const pid=i%2?2:1;finishKoscheiTurn(g,pid);finishKoscheiTurn(g,pid);expect(g.winner??null).toBe(i===4?2:null);}
 });
 it('Lacuna targets on adjacent Rubble across regions, excludes diagonals, and rechecks relative power after selection',async()=>{
   const g=board(),src=unit(g,'Lacuna Entity',1,1,{power:7}),cross=unit(g,'Burrower',1,1,{region:'underground',player:2,power:3}),near=unit(g,'Neighbor',2,1,{player:2,power:2}),off=unit(g,'Diagonal',0,0,{player:2,power:1});g.board[1][2].site!.rubble=true;
   await withModalQueueForTest(q=>{if(q.kind!=='single')throw Error(q.title);expect(q.options.map(o=>o.value)).toEqual(expect.arrayContaining([near.id,cross.id]));expect(q.options.map(o=>o.value)).not.toContain(off.id);near.power=8;q.resolve(near.id);},()=>resolveLacunaGenesis(g,1,src));expect(near.x).toBe(2);
   grantWard(cross,1,g);await resolveLacunaGenesis(g,1,src);expect([wardCount(cross),cross.region]).toEqual([0,'underground']);await resolveLacunaGenesis(g,1,src);expect(cross.region).toBe('surface');
 });
 it.each(['Sisters of Silence','Hillock Basilisk'])('Lacuna drag into void applies the %s timing from the publisher FAQ',async name=>{
   const g=board(),src=unit(g,'Lacuna Entity',1,1,{power:7,voidwalk:true,submerge:true}),victim=unit(g,name,2,1,{power:2,player:2});
   (src as any)._srcCard.voidwalk=true;(src as any)._srcCard.submerge=true;g.board[1][1].site=null;src.region='void';
   if(name==='Hillock Basilisk')(victim as any)._srcCard.text='Other minions here are disabled while at rest.';
   await settleTriggeredWork(g,()=>handleUnitSummoned(g,1,src,(src as any)._srcCard));
   expect(g.banished[2].map(c=>c.name)).toContain(name);expect(g.banished[1].some(c=>c.name===src.name)).toBe(name==='Sisters of Silence');
 });
});
