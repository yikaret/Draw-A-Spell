import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {activateQueenGuinevere,unitHasSubtype,fight,damageUnit,siteDestructionPrevented,processPendulumOfPerilAtEndOfTurn,processPanoramaManticoreAtEndOfTurn,markPhilosopherStoneUsed,philosopherStoneDiscountForCaster,putridPresenceAllowsSubsurfaceAttack,settleTriggeredWork,handleCardPlayed,availableMana,startGameForTest,handleUnitSummoned,grantWard,wardCount,withModalQueueForTest,mapRowToCard,normalizePoolRows,killUnitDirect,applyHoundsAuraForAll,enforcePiedPiperControl,processOrmInfestorAtEndOfTurn,resolveUnitEntryKeywordAbilities,unitAbilityValueNow,isMinionDisabledHere,unitIsSilenced,strikeDamagePlus,unitThresholdHPPlus,canSummonHere,moveUnitTo,type Game,type Token,type Card} from './App';
import {runSpell} from './abilities/spells';
type U=Extract<Card,{kind:'Unit'}>;
const rows=normalizePoolRows(JSON.parse(readFileSync(new URL('../public/cards.sorcery.pool.json',import.meta.url),'utf8')));
function physical(name:string){const row=rows.find(r=>r.name===name);if(!row)throw Error(name);return mapRowToCard(row)!;}
const av=(id:string):Extract<Card,{kind:'Avatar'}>=>({id,kind:'Avatar',name:'Sorcerer',code:'SORCERER',element:'Earth',power:1,life:20});
function board(){const g=startGameForTest({avatars:{1:{card:av('a')},2:{card:av('b')}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});g.phase='Main';g.turn=1;g.turnNumber=3;g.firstTurnSiteLock={1:false,2:false};
 for(const [y,row] of g.board.entries())for(const [x,c] of row.entries())c.site={id:`s${x}:${y}`,type:'Site',name:'Plain',controller:1,isWater:false,elements:['Earth']};return g;}
function unit(g:Game,name:string,x=1,y=1,plus:Partial<Token>={}){const c=physical(name) as U,t={...c,_srcCard:c,id:'u-'+name+'-'+Math.random(),name,x,y,region:'surface',kind:'Token',player:1,damage:0,carrying:[],tapped:false,summonedThisTurn:false,...plus} as Token;g.board[y][x].units.push(t);return t;}
const spell=(name:string)=>physical(name) as Extract<Card,{kind:'Spell'}>;
const all=(g:Game)=>g.board.flat().flatMap(c=>c.units);
describe('Phase 8 | spells, region boundaries and interruption',()=>{
 it('Pollimorph banishes the physical source but preserves the bearer identity, readiness, controller and held artifact',async()=>{
   const g=board(),c=g.avatars[1],u=unit(g,'Plumed Pegasus',c.x-1,c.y,{player:2,tapped:true});const original=(u as any)._srcCard;
   u.carrying=['sword'];g.artifacts.push({id:'sword',kind:'Artifact',name:'Sword',owner:2,player:2,carriedBy:u.id,x:u.x,y:u.y,region:u.region});
   await runSpell(g,1,spell('Pollimorph'),{kind:'click',x:u.x,y:u.y,targetRegion:'surface',casterId:c.id,declaredUnitTargets:[u.id]});
   expect([u.name,u.power,u.player,u.tapped,u.summonedThisTurn,u.submerge,u.airborne,u.carrying,g.artifacts[0].carriedBy]).toEqual(['Frog',0,2,true,false,true,false,['sword'],u.id]);
   expect(g.banished[2].some(card=>card.id===original.id)).toBe(true);expect(g.cemetery[2]).toEqual([]);expect(all(g).some(a=>a.id===u.id)).toBe(true);
 });
 it('Pollimorph lets the caster shrink an animated aura into one chosen location permanently, including its original second square',async()=>{
   const g=board(),c=g.avatars[1],u=unit(g,'Ogre Goons',c.x-1,c.y-1);const x=u.x,y=u.y;
   (u as any)._multiTileLocations=[{x,y,region:'surface'},{x:x+1,y,region:'surface'}];g.board[y][x+1].units.push(u);
   (u as any)._enchantressAura={aura:{id:'mist',kind:'Aura',name:'Mist',player:1,element:'Air',cost:1,sourceCardId:'original',anchor:{x,y},shape:'2x2'},owner:1};
   await withModalQueueForTest(q=>{expect(q.title).toBe('Pollimorph');if(q.kind==='single')q.resolve(1);},()=>runSpell(g,1,spell('Pollimorph'),{kind:'click',x,y,targetRegion:'surface',casterId:c.id,declaredUnitTargets:[u.id]}));
   expect([u.name,u.x,u.y,(u as any)._enchantressAura,all(g).filter(t=>t.id===u.id).length]).toEqual(['Frog',x+1,y,undefined,1]);expect(g.banished[1].map(c=>c.id)).toContain('original');
 });
 it('Psionic Blast disables the minions at its own caster, not the clicked location, other levels, fresh entrants or the Avatar',async()=>{
   const g=board(),c=unit(g,'Paladins of Bazia',2,2),e=unit(g,'Ogre Goons',2,2,{player:2}),other=unit(g,'Ogre Goons',0,0),sub=unit(g,'Pit Vipers',2,2,{region:'underground'});
   await runSpell(g,1,spell('Psionic Blast'),{kind:'immediate',casterId:c.id});
   expect([c.damage,wardCount(c),e.damage,other.damage,sub.damage,isMinionDisabledHere(g,c),isMinionDisabledHere(g,e)]).toEqual([0,0,1,0,0,true,true]);
   expect(isMinionDisabledHere(g,unit(g,'Petrosian Cavalry',2,2))).toBe(false);
   moveUnitTo(g,e,3,2,e.region,{sourcePlayer:1});expect(isMinionDisabledHere(g,e)).toBe(true);
 });
 it('Occult Ritual ignores enemy, disabled and other-region casters',async()=>{
   const g=board(),c=unit(g,'Paladins of Bazia',2,2);unit(g,c.name,2,2,{player:2});unit(g,c.name,2,2,{region:'underground'});const disabled=unit(g,c.name,2,2);(disabled as any)._slumberingDisabled=true;
   const mana=availableMana(g,1);await runSpell(g,1,spell('Occult Ritual'),{kind:'immediate',casterId:c.id});expect(availableMana(g,1)).toBe(mana+2);
 });
 it('Old Salt stops forced enemy movement even when the effect bypasses other anchors, but not after Silence',()=>{
   const g=board(),s=unit(g,'Old Salt Anchorman',1,1),u=unit(g,'Ogre Goons',2,2);
   expect(moveUnitTo(g,u,3,2,'surface',{sourcePlayer:2,bypassAnchor:true,teleport:true})).toBe(false);
   (s as any)._jackPermanentSilence=true;expect(moveUnitTo(g,u,3,2,'surface',{sourcePlayer:2,bypassAnchor:true,teleport:true})).toBe(true);
 });
 it('Pale Worm removes Ward, not just its visible effect: a site can be seen across regions while a unit cannot',()=>{
   const g=board(),u=unit(g,'Penitent Knight',2,2),s=g.board[2][2].site!;grantWard(u,1,g);grantWard(s,1,g);const w=unit(g,'Order of the Pale Worm',1,1,{region:'underground'});
   applyHoundsAuraForAll(g);expect([wardCount(s),wardCount(u)]).toEqual([0,1]);w.region='surface';applyHoundsAuraForAll(g);expect(wardCount(u)).toBe(0);
   (w as any)._jackPermanentSilence=true;applyHoundsAuraForAll(g);expect(wardCount(u)).toBe(0);expect(grantWard(u,1,g)).toBe(1);
 });
 it('Sacred Oak protects nearby sites, even when burrowed, but not against its controller or when disabled',()=>{
   const g=board(),u=unit(g,'Order of the Sacred Oak',2,2,{region:'underground'});expect([siteDestructionPrevented(g,1,1,2),siteDestructionPrevented(g,1,1,1)]).toEqual([true,false]);
   (u as any)._slumberingDisabled=true;expect(siteDestructionPrevented(g,1,1,2)).toBe(false);
 });
 it('White Wing does not replace its own entry but can banish another White Wing not cast from hand; suppression turns it off',async()=>{
   const g=board(),c=physical('Order of the White Wing') as U,a=unit(g,c.name);await handleUnitSummoned(g,1,a,c);expect(all(g)).toContain(a);
   const b=unit(g,c.name,1,2,{player:2});await handleUnitSummoned(g,2,b,c);expect(all(g)).not.toContain(b);expect(g.banished[2].map(x=>x.name)).toContain(b.name);
   (a as any)._slumberingDisabled=true;const e=unit(g,'Ogre Goons',1,2,{player:2});await handleUnitSummoned(g,2,e,physical(e.name) as U);expect(all(g)).toContain(e);
 });
 it('Manticore does not untap for a multielement Fire cast; it does untap for a non-Fire cast unless silenced',()=>{
   const g=board(),u=unit(g,'Panorama Manticore',1,1,{tapped:true});handleCardPlayed(g,1,physical('Queen Guinevere'));
   processPanoramaManticoreAtEndOfTurn(g,1);expect(u.tapped).toBe(true);handleCardPlayed(g,1,physical('Porcupine Pufferfish'));
   (u as any)._jackPermanentSilence=true;processPanoramaManticoreAtEndOfTurn(g,1);expect(u.tapped).toBe(true);delete (u as any)._jackPermanentSilence;
   processPanoramaManticoreAtEndOfTurn(g,1);expect(u.tapped).toBe(false);
 });
 it('Philosopher’s Stone discounts a multielement cast once and marks all four affinities used',()=>{
   const g=board(),u=g.avatars[1];g.artifacts.push({id:'stone',name:"Philosopher's Stone",kind:'Artifact',owner:1,player:1,carriedBy:u.id,x:u.x,y:u.y,region:u.region});u.carrying.push('stone');
   const queen=physical('Queen Guinevere') as U;expect(philosopherStoneDiscountForCaster(g,u,queen)).toBe(1);markPhilosopherStoneUsed(g,u,queen);
   for(const element of ['Earth','Air','Water','Fire'] as const)expect(philosopherStoneDiscountForCaster(g,u,element)).toBe(0);
 });
 it('Peace Offering can be given on entry and only creates a lasting truce when the gift succeeds, not under King Arthur',async()=>{
   for(const locked of [false,true]){const g=board();g.board[1][1].site!.controller=2;
     if(locked){const k=unit(g,'King Arthur',0,0);(k as any)._ownerPid=1;}
     const u=unit(g,'Peace Offering');await withModalQueueForTest(q=>{if(q.kind==='confirm')q.resolve(true);},()=>settleTriggeredWork(g,()=>handleUnitSummoned(g,1,u,physical(u.name) as U)));
     expect(u.player).toBe(locked?1:2);expect((g as any)._peaceOfferingBlocks?.length??0).toBe(locked?0:1);
   }
 });
 it('Pendulum must select the second location before killing either; Ward breaks and damage-only protection does not stop a kill',async()=>{
   const g=board(),a=unit(g,'Penitent Knight',1,1),b=unit(g,'Shellycoat',2,1),other=unit(g,'Plumed Pegasus',1,2);
   grantWard(a,1,g);g.artifacts.push({id:'p',name:'Pendulum of Peril',kind:'Artifact',player:1,owner:1,x:1,y:1,region:'surface'});
   await withModalQueueForTest(q=>{if(q.kind==='single'){expect(q.allowCancel).toBe(false);expect(wardCount(a)).toBe(1);const o=q.options.find(o=>o.label==='Tile 8');expect(o).toBeDefined();q.resolve(o!.value);}},()=>processPendulumOfPerilAtEndOfTurn(g,2));
   expect([all(g).includes(a),wardCount(a),all(g).includes(b),all(g).includes(other)]).toEqual([true,0,false,true]);
 });
 it('Purgatory life loss does not consume an Avatar’s Ward and checks the underground, not underwater, region of a dry site',()=>{
   const g=board(),av=g.avatars[2];grantWard(av,1,g);g.board[1][1].site!.name='Purgatory';
   const u=unit(g,'Ogre Goons',2,1,{region:'underground',player:2,subTypes:['Monster']});killUnitDirect(g,u);expect([av.life,wardCount(av)]).toEqual([19,1]);
   const v=unit(g,'Ogre Goons',2,1,{region:'underwater',player:2,subTypes:['Monster']});killUnitDirect(g,v);expect(av.life).toBe(19);
 });
 it('Profane Revenant cannot use its zero-base rule while silenced; enemy Evil or an ally across regions does not qualify',()=>{
   const g=board(),u=unit(g,'Profane Revenant',1,1,{subTypes:['Mortal']});(u as any)._srcCard={...(u as any)._srcCard,subTypes:['Mortal']};
   const ally=unit(g,'Ogre Goons',2,1,{player:2,subTypes:['Monster']});expect(strikeDamagePlus(g,u)).toBe(0);ally.player=1;ally.region='underground';expect(strikeDamagePlus(g,u)).toBe(0);
   (u as any)._jackPermanentSilence=true;expect(strikeDamagePlus(g,u)).toBeGreaterThan(0);
 });
 it('Putrid Presence permits attacking a nearby site below, independently of the source’s region; disability removes permission',()=>{
   const g=board(),u=unit(g,'Putrid Presence',1,1,{region:'underground'});expect(putridPresenceAllowsSubsurfaceAttack(g,2,2)).toBe(true);
   (u as any)._slumberingDisabled=true;expect(putridPresenceAllowsSubsurfaceAttack(g,2,2)).toBe(false);
 });
 it('Planar Gate grants Voidwalk across multiple voids, then revokes the boon on leaving the void',()=>{
   const g=board(),u=unit(g,'Petrosian Cavalry',0,1);g.board[1][0].site!.name='Planar Gate';g.board[1][1].site=null;g.board[1][2].site=null;
   expect(moveUnitTo(g,u,1,1,'void')).toBe(true);expect(unitAbilityValueNow(g,u,'voidwalk')).toBe(1);
   expect(moveUnitTo(g,u,2,1,'void')).toBe(true);expect(moveUnitTo(g,u,3,1,'surface')).toBe(true);expect(unitAbilityValueNow(g,u,'voidwalk')).toBe(0);
 });
 it('Panpipes of Pnom raise even zero-power strikes to two, not the attacker’s power, as the specific FAQ requires',()=>{
   const g=board(),att=unit(g,'Petrosian Cavalry',1,1,{power:0,atk:0,def:8}),def=unit(g,'Ogre Goons',1,1,{player:2});
   g.artifacts.push({id:'pipes',name:'Panpipes of Pnom',kind:'Artifact',owner:1,player:1,x:2,y:1,region:'surface'});fight(g,att,[def],true);
   expect([strikeDamagePlus(g,att),def.damage]).toEqual([0,2]);
 });
 it('Plate of the Whale protects a four-power Avatar once per turn but never a three-power bearer',()=>{
   const g=board(),a=g.avatars[1];a.power=4;g.artifacts.push({id:'plate',name:'Plate of the Whale',kind:'Artifact',owner:1,player:1,x:a.x,y:a.y,region:a.region,carriedBy:a.id});a.carrying.push('plate');
   damageUnit(g,a,1);damageUnit(g,a,1);expect(a.life).toBe(19);g.turnNumber++;a.power=3;damageUnit(g,a,1);expect(a.life).toBe(18);
 });
 it('Only the Persecutor’s cards see its brand: the target keeps its Ward and the rival Purgatory does not trigger',()=>{
   const g=board(),u=unit(g,'Penitent Knight',2,1,{player:2});(u as any)._brandedEvilTurn=g.turnNumber;(u as any)._brandedEvilByPid=1;
   expect([unitHasSubtype(g,u,'Evil',1),unitHasSubtype(g,u,'Evil',2),unitHasSubtype(g,u,'Evil'),grantWard(u,1,g)]).toEqual([true,false,false,1]);
   Object.assign(g.board[1][1].site!,{name:'Purgatory',controller:1});Object.assign(g.board[2][1].site!,{name:'Purgatory',controller:2});
   killUnitDirect(g,u);expect(g.avatars[2].life).toBe(19);
 });
 it('A silenced Assassin entering the void does not gain Stealth; an active one does',()=>{
   for(const silenced of [false,true]){const g=board(),u=unit(g,'Phase Assassin',1,1);g.board[1][2].site=null;(u as any)._jackPermanentSilence=silenced;
     expect(moveUnitTo(g,u,2,1,'void',{sourcePlayer:1,teleport:true})).toBe(true);expect(!!u.stealth).toBe(!silenced);}
 });
 it('Novice Necromancer has Spellcaster and its Genesis summons one allied Skeleton at the source',async()=>{
   const g=board(),u=unit(g,'Novice Necromancer',2,1);await handleUnitSummoned(g,1,u,physical(u.name) as U);
   expect(u.spellcaster).toBe(true);expect(g.board[1][2].units.filter(a=>a.name==='Skeleton'&&a.player===1)).toHaveLength(1);
 });
 it('A tapped Queen can untap herself once; there is no tap cost or cross-region target',async()=>{
   const g=board(),q=unit(g,'Queen Guinevere',1,1,{tapped:true}),sub=unit(g,'Pit Vipers',1,1,{region:'underground',tapped:true});
   expect(await activateQueenGuinevere(g,q.id,sub.id)).toBe(false);expect(await activateQueenGuinevere(g,q.id,q.id)).toBe(true);expect(q.tapped).toBe(false);
   q.tapped=true;expect(await activateQueenGuinevere(g,q.id,q.id)).toBe(false);
 });
 it('One-shot Wizard’s mandatory Genesis can grant Spellcaster without a die/random outcome',async()=>{
   const g=board(),u=unit(g,'One-shot Wizard');await withModalQueueForTest(q=>{if(q.kind==='single'){expect(q.allowCancel).toBe(false);q.resolve('spellcaster');}},()=>settleTriggeredWork(g,()=>handleUnitSummoned(g,1,u,physical(u.name) as U)));
   expect((u as any)._oneShotSpellcasterTurn).toBe(g.turnNumber);
 });
});
