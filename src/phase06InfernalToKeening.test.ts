import {describe,it,expect} from 'vitest';
import {processInfernalLegionAtEndOfTurn,processInvasionAtEndOfTurn,startGameForTest,activateInnsmouthDock,resolveInstigatorImp,resolveJackAssassination,placeIronShackles,grantWard,wardCount,unitIsSilenced,strikeDamagePlus,moveUnitTo,onArtifactConjured,syncInfusionFactoryAutomata,isMinionDisabledHere,unitCannotBeDisabled,killUnitDirect,withModalQueueForTest,canSummonHere,unitAbilityValueNow,fight,handleUnitSummoned,settleTriggeredWork,type Token,type Artifact,type Card,type Game,type PlayerId} from './App';
import {runSpell} from './abilities/spells';
import {onPlayerDrawnCard,siteProvidesForPlayer,modifiedCostFor,beginCastFromHand,resolvePendingPlayOnCell,playUnitFromHand,availableMana} from './App';
const av=(id:string):Extract<Card,{kind:'Avatar'}>=>({id,kind:'Avatar',name:'Sorcerer',code:'SORCERER',element:'Earth',power:1,life:20});
function board(){const g=startGameForTest({avatars:{1:{card:av('a')},2:{card:av('b')}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});g.phase='Main';g.turn=1;g.turnNumber=3;g.firstTurnSiteLock={1:false,2:false};
 for(const [y,row] of g.board.entries())for(const [x,c] of row.entries())c.site={id:`s${x}:${y}`,type:'Site',name:'Plain',controller:1,isWater:false,elements:['Earth']};return g;}
const card=(name:string,plus:Partial<Extract<Card,{kind:'Unit'}>>={}):Extract<Card,{kind:'Unit'}>=>({name,id:name,kind:'Unit',element:'Earth',power:12,cost:1,threshold:{},spellcaster:false,...plus});
function unit(g:Game,name:string,x=1,y=1,plus:Partial<Token>={}){const c=card(name),t={...c,_srcCard:c,id:'u-'+name,name,x,y,region:'surface',kind:'Token',player:1,damage:0,carrying:[],tapped:false,summonedThisTurn:false,...plus} as Token;g.board[y][x].units.push(t);return t;}
const spell=(name:string):Extract<Card,{kind:'Spell'}>=>({name,id:name,kind:'Spell',cost:1,threshold:{},element:'Fire'});
const here=(g:Game,t:Token)=>g.board.flat().some(c=>c.units.some(u=>u.id===t.id));
function gear(g:Game,b:Token,name:string,owner:PlayerId=b.player){const a:Artifact={id:'art-'+name,kind:'Artifact',name,player:b.player,owner,x:b.x,y:b.y,region:b.region,carriedBy:b.id};g.artifacts.push(a);b.carrying.push(a.id);return a;}
const gen=(g:Game,t:Token)=>settleTriggeredWork(g,()=>handleUnitSummoned(g,t.player,t,(t as any)._srcCard));
const siteAura=(g:Game,name:string,x=1,y=1)=>{g.auras.push({id:name+g.auras.length,kind:'Aura',name,player:1,element:'Fire',cost:1,threshold:{},shape:'2x2',anchor:{x,y}});};
const cast=(g:Game,n:string,t:Token)=>runSpell(g,1,spell(n),{kind:'click',x:t.x,y:t.y,casterId:g.avatars[1].id,targetRegion:t.region,declaredUnitTargets:[t.id]});
const water=(g:Game,x:number,y:number)=>Object.assign(g.board[y][x].site!,{name:'Lake',isWater:true,elements:['Water']});
describe('Phase 06 | card text versus board events',()=>{
 it('Infernal Legion hits its own site, allied and enemy units, and avatars, not diagonals, subsurface, or itself',()=>{
   const g=board(),l=unit(g,'Infernal Legion',2,2),ally=unit(g,'Ally',2,2),enemy=unit(g,'Enemy',3,2,{player:2}),far=unit(g,'Diagonal',3,1),under=unit(g,'Burrowed',2,2,{region:'underground'});
   const life=g.avatars[1].life;processInfernalLegionAtEndOfTurn(g,2);expect(ally.damage).toBe(0);processInfernalLegionAtEndOfTurn(g,1);
   expect([l,ally,enemy,far,under].map(u=>u.damage)).toEqual([0,3,3,0,0]);expect(g.avatars[1].life).toBe(life-3);
   (g as any)._tempSilencedUnits={[l.id]:g.turnNumber};processInfernalLegionAtEndOfTurn(g,1);expect(ally.damage).toBe(3);
 });
 it('Iron Maiden uses the count across draw types; Magellan connects the edges while regional boundaries remain',()=>{
   const g=board(),av=g.avatars[1];av.x=0;av.y=3;
   g.artifacts.push({id:'m',kind:'Artifact',name:'Iron Maiden',x:4,y:3,region:'surface',player:2,owner:2},{id:'gl',kind:'Artifact',name:'Magellan Globe',x:1,y:0,region:'surface',player:1,owner:1});
   const life=av.life;onPlayerDrawnCard(g,1);onPlayerDrawnCard(g,1);expect(av.life).toBe(life-3);g.artifacts[0].region='underground';onPlayerDrawnCard(g,1);expect(av.life).toBe(life-3);
 });
 it('Joyous Garde reads its controller’s current back row for both resources',()=>{
   const g=board();for(const pid of [1,2] as const)for(const row of [0,1,3]){
     const site=g.board[row][1].site!;Object.assign(site,{controller:pid,name:'Joyous Garde',_pos:{x:1,y:row}});
     expect(siteProvidesForPlayer(g,site,pid)).toBe(row===(pid===1?3:0));expect(siteProvidesForPlayer(g,site,pid,{mana:true})).toBe(row===(pid===1?3:0));
   }
 });
 it('Intrepid Hero has conditional Lethal against Evil, not against ordinary Mortals',()=>{
   for(const evil of [true,false]){const g=board(),hero=unit(g,'Intrepid Hero',1,1,{power:3}),foe=unit(g,'Foe',1,1,{player:2,power:9,subTypes:[evil?'Demon':'Mortal']});
     fight(g,hero,[foe],true);expect(here(g,foe)).toBe(!evil);}
 });
 it('Joust targets the enemy but not its allied rider: an enemy Ward breaks and neither steps',async()=>{
   const g=board(),a=unit(g,'Rider',0,1),b=unit(g,'Rival',1,1,{player:2});grantWard(a,1,g);grantWard(b,1,g);
   await runSpell(g,1,spell('Joust!'),{kind:'click',x:1,y:1,declaredUnitTargets:[a.id,b.id]});expect([a.x,b.x,wardCount(a),wardCount(b)]).toEqual([0,1,1,0]);
 });
 it('Joust can target an enemy here, but co-located riders neither step nor fight',async()=>{
   const g=board(),a=unit(g,'Rider'),b=unit(g,'Rival',1,1,{player:2});expect(await runSpell(g,1,spell('Joust!'),{kind:'click',x:1,y:1,declaredUnitTargets:[a.id,b.id]})).toBe(true);expect([a.damage,b.damage]).toEqual([0,0]);
 });
 it('Just a Rock can be conjured normally even when no unit carries equipment',async()=>{
   const g=board(),c={kind:'ArtifactCard' as const,id:'rock',name:'Just a Rock',cost:1};g.handSpells[1].push(c);
   await withModalQueueForTest(q=>{if(q.kind==='confirm')q.resolve(true);if(q.kind==='single')q.resolve(q.options[0].value);},async()=>{await beginCastFromHand(g,1,c.id);await resolvePendingPlayOnCell(g,0,1);});
   expect(g.artifacts.find(a=>a.name===c.name)).toMatchObject({x:0,y:1});expect(g.handSpells[1]).not.toContain(c);
 });
 it.each([0,4])('Keening Banshee lets its controller elect %i mana after an allied Mortal died',async price=>{
   const g=board(),c=card('Keening Banshee',{cost:4,power:3});g.handSpells[1].push(c);g.unitsDiedThisTurn={1:[card('Mortal',{subTypes:['Mortal']})],2:[]};const before=availableMana(g,1);expect(modifiedCostFor(g,2,c,4)).toBe(4);
   await withModalQueueForTest(q=>{if(q.kind==='confirm')q.resolve(true);if(q.kind==='single')q.resolve(q.title==='Keening Banshee'&&String(q.message).includes('cost')?price:q.options[0].value);},async()=>{(g as any)._pendingUnitMode={pid:1,cardId:c.id,source:'hand'};await playUnitFromHand(g,1,1,1,'surface');});
   expect(g.board[1][1].units.map(u=>u.name),g.log.join(' | ')).toContain(c.name);expect(availableMana(g,1)).toBe(before-price);
 });
 it('Invasion considers underground occupation, summons only to empty opposing sites and expires after its third friendly turn',()=>{
   const g=board();siteAura(g,'Invasion');g.board[1][1].site!.controller=2;g.board[1][2].site!.controller=2;unit(g,'Burrowed',1,1,{region:'underground'});
   processInvasionAtEndOfTurn(g,2);expect(g.board[1][2].units).toHaveLength(0);for(let i=0;i<3;i++)processInvasionAtEndOfTurn(g,1);
   expect(g.board[1][1].units.map(u=>u.name)).toEqual(['Burrowed']);expect(g.board[1][2].units.map(u=>u.name)).toEqual(['Foot Soldier']);expect(g.auras).toHaveLength(0);
 });
 it('Infiltrate consumes enemy Ward, taps even if Stealth is forbidden, and never substitutes a co-located victim',async()=>{
   const g=board(),u=unit(g,'Enemy',1,1,{player:2}),b=unit(g,'Other',1,1,{player:2});
   grantWard(u,1,g);await cast(g,'Infiltrate',u);expect([wardCount(u),u.player,u.tapped]).toEqual([0,2,false]);
   (u as any)._srcCard.text="Can't be modified.";await cast(g,'Infiltrate',u);expect([u.player,u.tapped,!!u.stealth]).toEqual([2,true,false]);expect(b.tapped).toBe(false);
   await cast(g,'Infiltrate',b);expect([b.player,b.stealth,b.tapped]).toEqual([1,true,true]);
 });
 it('Into the Abyss offers both water and orthogonal void (never diagonal), does not grant Submerge and respects Ward',async()=>{
   const g=board(),u=unit(g,'Victim',1,1,{player:2});water(g,1,1);g.board[1][0].site=null;g.board[0][0].site=null;
   grantWard(u,1,g);await cast(g,'Into the Abyss',u);expect([wardCount(u),here(g,u)]).toEqual([0,true]);
   await withModalQueueForTest(q=>{if(q.kind!=='single')throw Error(q.title);expect(q.options.map(o=>o.value)).toEqual(['water','0,1']);q.resolve('water');},()=>cast(g,'Into the Abyss',u));
   expect(here(g,u)).toBe(false);expect(g.cemetery[2].map(c=>c.name)).toContain(u.name);expect(u.submerge).not.toBe(true);
 });
 it('Innsmouth Dock lures by a real subsurface step and cannot lure twice or use an immobile minion',async()=>{
   const g=board();water(g,1,1);water(g,2,1);g.board[1][1].site!.name='Innsmouth Dock';
   const u=unit(g,'Diver',2,1,{region:'underwater',submerge:true});expect(await activateInnsmouthDock(g,1,1,1)).toBe(true);expect([u.x,u.region]).toEqual([1,'underwater']);expect(await activateInnsmouthDock(g,1,1,1)).toBe(false);
 });
 it('Instigator can choose its own location and which two of three enemy minions fight using attack, not defense',async()=>{
   const g=board(),imp=unit(g,'Instigator Imp'),a=unit(g,'A',1,1,{atk:1,def:8,player:2}),b=unit(g,'B',1,1,{atk:2,def:8,player:2}),c=unit(g,'C',1,1,{atk:3,def:8,player:2});
   await withModalQueueForTest(q=>{if(q.kind!=='single')throw Error(q.title);q.resolve(String(q.message).includes('two')?2:0);},()=>resolveInstigatorImp(g,imp));expect([a,b,c].map(u=>u.damage)).toEqual([0,3,2]);
 });
 it('Talus is one printed three-power Automaton, cannot be disabled or moved by another effect, and dies as one artifact',()=>{
   const g=board(),a:Artifact={id:'talus',name:'Iron Man Talus',kind:'Artifact',player:1,owner:1,region:'surface',x:1,y:1,subTypes:['Automaton']};g.artifacts.push(a);g.board[1][1].artifacts.push(a);onArtifactConjured(g,a);
   const t=g.board[1][1].units.find(u=>u.name===a.name) as Token;expect(t).toBeTruthy();expect(strikeDamagePlus(g,t)).toBe(3);expect(unitCannotBeDisabled(g,t)).toBe(true);
   expect(moveUnitTo(g,t,2,1,'surface',{sourceMagic:true,sourcePlayer:1})).toBe(false);
   g.board[1][1].site!.name='Infusion Factory';syncInfusionFactoryAutomata(g);expect(g.board[1][1].units.filter(u=>u.name===a.name)).toHaveLength(1);expect(strikeDamagePlus(g,t)).toBe(2);
   killUnitDirect(g,t);expect(g.cemetery[1].filter(c=>c.name===a.name)).toHaveLength(1);
 });
 it('Shackles target in the caster’s region; a Ward leaves them loose and a successful attachment disables the bearer',()=>{
   const g=board(),u=unit(g,'Victim',1,1,{player:2,region:'underground'}),caster=unit(g,'Caster',0,1,{region:'underground'});const make=(id:string):Artifact=>({id,kind:'Artifact',name:'Iron Shackles',owner:1,player:1,x:0,y:1,region:'surface'});
   expect(placeIronShackles(g,1,make('wrong'),u.id,g.avatars[1])).toBe(false);grantWard(u,1,g);const a=make('a');expect(placeIronShackles(g,1,a,u.id,caster)).toBe(true);expect([a.carriedBy,wardCount(u),a.region]).toEqual([null,0,'underground']);expect(g.board[1][1].artifacts).toContain(a);
   const b=make('b');placeIronShackles(g,1,b,u.id,caster);expect(isMinionDisabledHere(g,u)).toBe(true);expect(u.carrying).toEqual(['b']);
 });
 it('Jack silences then kills without a damage event or losing Stealth; Ward preserves the silenced Mortal and Jack must survive his arrival',()=>{
   const g=board(),jack=unit(g,'Jack the Ripper',1,1,{stealth:true}),u=unit(g,'Mortal',1,1,{subTypes:['Mortal'],player:2});grantWard(u,1,g);
   expect(resolveJackAssassination(g,jack,u.id)).toBe(true);g.turnNumber++;expect([here(g,u),wardCount(u),unitIsSilenced(g,u),jack.stealth]).toEqual([true,0,true,true]);resolveJackAssassination(g,jack,u.id);expect(here(g,u)).toBe(false);
   const other=unit(g,'Buried',1,1,{subTypes:['Mortal'],region:'underground'});jack.region='underground';expect(resolveJackAssassination(g,jack,other.id)).toBe(false);expect(here(g,other)).toBe(true);
 });
 it('Jack can actually be cast from hand into a hostile void with a Mortal, but dies to the void before his victim',async()=>{
   const g=board(),c=card('Jack the Ripper',{stealth:true,subTypes:['Monster','Mortal']});g.board[1][1].site=null;
   const u=unit(g,'Void Mortal',1,1,{subTypes:['Mortal'],voidwalk:true,region:'void',player:2});g.handSpells[1].push(c);
   (g as any)._pendingUnitMode={pid:1,cardId:c.id,source:'hand'};expect(canSummonHere(g,1,1,1,'void',c,{casting:true})).toBe(true);
   await withModalQueueForTest(q=>{if(q.kind==='confirm')q.resolve(true);if(q.kind==='single')q.resolve(q.options.find(o=>o.value==='void')?.value??q.options[0].value);},()=>playUnitFromHand(g,1,1,1,'void'));
   expect(g.banished[1].some(dead=>dead.id===c.id)).toBe(true);expect(g.handSpells[1]).not.toContain(c);expect([here(g,u),unitIsSilenced(g,u)]).toEqual([true,false]);
 });
 it('Jihad permits allied multi-element Fire minions below affected enemy sites; distinct Jihads contribute independently',()=>{
   const g=board();g.board[1][1].site!.controller=2;siteAura(g,'Jihad');siteAura(g,'Jihad');
   expect(canSummonHere(g,1,1,1,'underground',{...card('Digger',{burrowing:true}),elements:['Fire','Earth']} as any)).toBe(true);
   const u=unit(g,'Firedigger',1,1,{region:'underground',element:'Earth'});(u as any)._srcCard.threshold={Earth:1,Fire:1};expect(strikeDamagePlus(g,u)).toBe(14);
 });
 it('Invigorate heals independently when its chosen ally cannot be modified',async()=>{
   const g=board(),u=unit(g,'Jormungand',0,1);(u as any)._srcCard.text="Occupies all outer locations safely, and can't be modified.";g.avatars[1].life=12;await cast(g,'Invigorate',u);expect(g.avatars[1].life).toBe(15);expect((u as any)._tempPowerBonus??0).toBe(0);
 });
});
