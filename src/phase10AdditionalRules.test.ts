import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {startGameForTest,handleUnitSummoned,grantWard,wardCount,withModalQueueForTest,mapRowToCard,normalizePoolRows,killUnitDirect,unitAbilityValueNow,isMinionDisabledHere,unitIsSilenced,strikeDamagePlus,unitThresholdHPPlus,moveUnitTo,damageUnit,siteAbilitiesSuppressedAt,processSirGaherisAtEndOfTurn,processSilverValkyriesAtEndOfTurn,processSlyFoxAtEndOfTurn,fight,sirMordredExecute,choosePercevalQuest,projectileBlockedBySite,triggerShrikeOrchard,releaseBoundEvil,declareKnightAttackTargets,finishAgravaineAttack,siegeGiantThrow,armSpearmarshal,trySlimyMutants,trySinisterPond,transformIntoPhysicalForm,activateRiderAction,ensnareWithTristan,slobbermawGenesis,withSimultaneousDamage,gainMana,availableMana,beginTurnForTest,applyHoundsAuraForAll,activateSirGarethRevealFromHand,type Game,type Token,type Card} from './App';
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
describe('Phase 10 | Knights, sites, damage and turn timing',()=>{
 it('Agravaine strikes after the declaration and not on a counterstrike; Kay untaps only for the weaker actual target',()=>{
   const g=board(),k=unit(g,'Sir Kay',1,1,{tapped:true}),a=unit(g,'Sir Agravaine',1,1,{stealth:true}),d=unit(g,'Sir Agravaine',2,2),enemy=unit(g,'Ogre Goons',1,1,{player:2,atk:1,def:1});
   expect(declareKnightAttackTargets(g,k,enemy)).toEqual([{source:a.id,target:enemy.id}]);expect(k.tapped).toBe(false);expect(enemy.damage).toBe(0);
   finishAgravaineAttack(g,{source:a.id,target:enemy.id});expect(all(g)).not.toContain(enemy);expect(a.stealth).toBe(true);
   const strong=unit(g,'Ogre Goons',1,1,{player:2,atk:9,def:9});k.tapped=true;declareKnightAttackTargets(g,k,strong);expect(k.tapped).toBe(true);
 });
 it('Balin replaces the actual site, buries other minions without affecting himself, and sends the Site card to its owner',()=>{
   const g=board(),av=g.avatars[2],b=unit(g,'Sir Balin',av.x,av.y),rat=unit(g,'Sewer Rats',av.x,av.y),c=g.board[av.y][av.x].site!;c.name='Shallow Grave';c.controller=2;
   fight(g,b,[av],true);expect(g.board[av.y][av.x].site?.name).toBe('Rubble');expect(g.cemetery[2].some(c=>c.name==='Shallow Grave')).toBe(true);expect(rat.region).toBe('underground');expect(b.region).toBe('surface');
 });
 it('Ironside gains +3 on enemy turns only and loses the bonus if disabled',()=>{
   const g=board(),u=unit(g,'Sir Ironside');const normal=strikeDamagePlus(g,u);g.turn=2;expect(strikeDamagePlus(g,u)).toBe(normal+3);
   (u as any)._slumberingDisabled=true;expect(strikeDamagePlus(g,u)).toBe(normal);
 });
 it('Priamus protects an ally against Lethal without preventing the damage; disabled Priamus does not',()=>{
   const g=board(),p=unit(g,'Sir Priamus'),f=unit(g,'Ogre Goons',2,2),s=unit(g,'Sirocco Scorpions',1,1,{player:2});damageUnit(g,f,1,{sourceUnit:s,lethal:true});expect(all(g)).toContain(f);expect(f.damage).toBe(1);
   (p as any)._slumberingDisabled=true;damageUnit(g,f,1,{sourceUnit:s,lethal:true});expect(all(g)).not.toContain(f);
 });
 it('Templar and Shellycoat prevent the appropriate unit damage; a disabled Templar loses its immunity',()=>{
   const g=board(),t=unit(g,'Sirian Templar'),d=unit(g,'Shackled Demon',2,2,{player:2}),s=unit(g,'Shellycoat');damageUnit(g,t,1,{sourceUnit:d});expect(t.damage).toBe(0);damageUnit(g,s,1,{sourceUnit:d});expect(s.damage).toBe(0);
   (t as any)._slumberingDisabled=true;damageUnit(g,t,1,{sourceUnit:d});expect(t.damage).toBe(1);
 });
 it('Yvain bonuses stack from two active adjacent Knights but not from a diagonal Knight',()=>{
   const g=board(),beast=unit(g,'Sewer Rats',1,1),a=unit(g,'Sir Yvain',1,1),b=unit(g,'Sir Yvain',2,1),d=unit(g,'Sir Yvain',2,2);const original=strikeDamagePlus(g,beast);
   for(const u of [a,b,d])(u as any)._yvainCompanionId=beast.id;expect(strikeDamagePlus(g,beast)).toBe(original+4);(b as any)._slumberingDisabled=true;expect(strikeDamagePlus(g,beast)).toBe(original+2);
 });
 it('tries Sinister Pond on an opposing Mortal, preserving the controller, wounds, marks and tap state, without Genesis',()=>{
   const g=board();g.board[1][1].site!.name='Sinister Pond';const m=unit(g,'Field Laborers',1,1,{player:2,damage:1,tapped:true}),card=physical('Shackled Demon') as U;grantWard(m,1,g);g.handSpells[1].push(card);gainMana(g,1,10);const before=availableMana(g,1),old=physical('Field Laborers') as U;
   expect(trySinisterPond(g,1,m,card)).toBe(true);expect(availableMana(g,1)).toBe(before-Math.max(0,card.cost-old.cost));expect(m).toMatchObject({name:card.name,player:2,tapped:true,damage:1});expect(wardCount(m)).toBe(1);expect((m as any)._boundEvil).toBeUndefined();expect((m as any)._ownerPid).toBe(1);
 });
 it('Slimy Mutants transforms an already tapped surface Submerge ally for 3, without refreshing damage or summoning it again',()=>{
   const g=board(),m=unit(g,'Shellycoat',1,1,{tapped:true,damage:1}),card=physical('Slimy Mutants') as U;g.handSpells[1].push(card);gainMana(g,1,3);const mana=availableMana(g,1);
   expect(trySlimyMutants(g,1,m,card)).toBe(true);expect(m).toMatchObject({name:card.name,damage:1,tapped:true,summonedThisTurn:false});expect(availableMana(g,1)).toBe(mana-3);
 });
 it('Siege Giant and Spearmarshal pay no tap and each works only once per turn',()=>{
   const g=board(),gi=unit(g,'Siege Giant',1,1,{tapped:true}),a=unit(g,'Sewer Rats'),occ=unit(g,'Ogre Goons',2,2),m=unit(g,'Spearmarshal',1,2,{tapped:true});
   expect(siegeGiantThrow(g,gi,a,2,2)).toBe(true);expect(a).toMatchObject({x:2,y:2});expect(siegeGiantThrow(g,gi,a,3,2)).toBe(false);expect(gi.tapped).toBe(true);
   expect(armSpearmarshal(g,m)).toBe(true);expect(armSpearmarshal(g,m)).toBe(false);expect(g.artifacts.some(c=>c.carriedBy===m.id&&c.name==='Lance')).toBe(true);
 });
 it('Tristan consumes the once-per-turn use into Ward, then applies an untap skip to a legal minion on a later turn',()=>{
   const g=board(),u=unit(g,'Sir Tristan'),e=unit(g,'Ogre Goons',2,2,{player:2});grantWard(e,1,g);expect(ensnareWithTristan(g,u,e)).toBe(true);expect(e.tapped).toBe(false);expect(ensnareWithTristan(g,u,e)).toBe(false);g.turnNumber++;expect(ensnareWithTristan(g,u,e)).toBe(true);expect(e.skipUntapOnce).toBe(true);
 });
 it('the controller of a Beast may carry an enemy Sir Tom Thumb; the passenger remains under his original controller',async()=>{
   const g=board(),mount=unit(g,'Sewer Rats'),r=unit(g,'Sir Tom Thumb',1,1,{player:2});await withModalQueueForTest(q=>{if(q.kind==='single')q.resolve(r.id as never);},()=>activateRiderAction(g,1,mount.id,'pickup'));
   expect((r as any)._ridingUnitId).toBe(mount.id);moveUnitTo(g,mount,2,1,'surface');expect(r).toMatchObject({x:2,y:1,player:2});
 });
 it('Sling Pixies use the unit source’s power rather than a damage packet’s size, including non-strike ability damage',()=>{
   const g=board(),p=unit(g,'Sling Pixies',1,1,{power:10,atk:10,def:10}),d=unit(g,'Ogre Goons',1,1,{player:2,atk:5,def:5});
   damageUnit(g,p,1,{sourceUnit:d});expect(p.damage).toBe(0);d.atk=d.def=2;damageUnit(g,p,4,{sourceUnit:d});expect(p.damage).toBe(4);
 });
 it('Slobbermaw can decline even when alone, or sacrifice a warded Black Cat without consuming a life',async()=>{
   const g=board(),u=unit(g,'Slobbermaw'),life=g.avatars[1].life;await withModalQueueForTest(q=>{if(q.kind==='single')q.resolve('damage' as never);},()=>slobbermawGenesis(g,u));expect(g.avatars[1].life).toBe(life-4);const cat=unit(g,'Black Cat');grantWard(cat,1,g);
   await withModalQueueForTest(q=>{if(q.kind==='single')q.resolve(cat.id as never);},()=>slobbermawGenesis(g,u));expect(all(g)).not.toContain(cat);expect(all(g)).toContain(u);
 });
 it('Squirming Mass gains both stats, never escapes its own simultaneous lethal damage, and ignores distant regions',()=>{
   const g=board(),m=unit(g,'Squirming Mass',1,1,{atk:3,def:3}),e=unit(g,'Ogre Goons',2,2,{player:2,atk:2,def:4});killUnitDirect(g,e);expect(m.atk).toBe(6);expect(m.def).toBe(6);
   const f=unit(g,'Ogre Goons',2,2,{player:2});withSimultaneousDamage(g,()=>{damageUnit(g,f,10);damageUnit(g,m,6);});expect(all(g)).not.toContain(m);
 });
 it('Stargazer counts both sides but not the same void minion twice',async()=>{
   const g=board(),u=unit(g,'Stargazer'),m=unit(g,'Spectral Stalker',4,0,{player:2,region:'void'});g.board[0][3].units.push(m);g.decks[1].spellbook.push(spell('Shrink'),spell('Shrink'));await handleUnitSummoned(g,1,u,physical(u.name) as U);
   expect(g.decks[1].spellbook).toHaveLength(1);
 });
});
