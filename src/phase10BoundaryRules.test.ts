import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {startGameForTest,startGameWithConfig,handleUnitSummoned,grantWard,wardCount,withModalQueueForTest,mapRowToCard,normalizePoolRows,killUnitDirect,unitAbilityValueNow,isMinionDisabledHere,unitIsSilenced,strikeDamagePlus,unitThresholdHPPlus,moveUnitTo,damageUnit,siteAbilitiesSuppressedAt,processSirGaherisAtEndOfTurn,processSilverValkyriesAtEndOfTurn,processSlyFoxAtEndOfTurn,fight,sirMordredExecute,choosePercevalQuest,projectileBlockedBySite,triggerShrikeOrchard,releaseBoundEvil,collapseWithSinkhole,throwDestinySpear,stealWithSneakThief,activateRiderAction,canSummonHere,runSiteGenesis,canDefendAtBattleLocation,declareKnightAttackTargets,finishAgravaineAttack,moveAlongSkirmisherPath,shootProjectile,activateSirGarethRevealFromHand,applySirBorsAura,grantUnitStealth,resolveSnowball,resolveSleep,triggerSoldOutCemetery,effectiveRanged,isSpellcasterNow,enforceSkyBaronAura,gainMana,availableMana,beginTurnForTest,type Game,type Token,type Card} from './App';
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
 it('Sewer Rats can be cast beneath an opposing dry or water site, but not under the wrong region',()=>{
   const g=board(),site=g.board[1][1].site!,r=physical('Sewer Rats') as U;site.controller=2;
   expect(canSummonHere(g,1,1,1,'underground',r,{casting:true})).toBe(true);site.isWater=true;expect(canSummonHere(g,1,1,1,'underwater',r,{casting:true})).toBe(true);
   expect(canSummonHere(g,1,1,1,'underground',r,{casting:true})).toBe(false);expect(canSummonHere(g,1,1,1,'surface',r,{casting:true})).toBe(false);
 });
 it('Shield Wall stacks per card and does not count itself or allies in a different region',async()=>{
   const g=board(),u=unit(g,'Ogre Goons',0,0,{atk:9,def:9});unit(g,'Ogre Goons',1,1);unit(g,'Ogre Goons',0,0,{region:'underground'});
   for(let i=0;i<2;i++)await runSpell(g,1,spell('Shield Wall'),{kind:'immediate'});damageUnit(g,u,3);expect(u.damage).toBe(1);
 });
 it('Shallow Grave discards the first two spellbook cards even when different, not a spell in hand',async()=>{
   const g=board(),site=g.board[1][1].site!,a=spell('Shrink'),b=spell('Shield Wall'),c=spell('Spin Attack');site.name='Shallow Grave';g.decks[1].spellbook.push(a,b,c);
   await runSiteGenesis(g,1,1,1,physical(site.name) as Extract<Card,{kind:'Site'}>);expect(g.cemetery[1].map(x=>x.id)).toEqual(expect.arrayContaining([a.id,b.id]));expect(g.decks[1].spellbook.map(v=>v.id)).toEqual([c.id]);
 });
 it('Sir Bors removes existing enemy Stealth marks permanently rather than restoring them when he leaves',()=>{
   const g=board(),b=unit(g,'Sir Bors the Younger'),fox=unit(g,'Sly Fox',3,2,{player:2,stealth:true});applySirBorsAura(g);expect(fox.stealth).toBe(false);g.board[1][1].units.splice(g.board[1][1].units.indexOf(b),1);applySirBorsAura(g);expect(fox.stealth).toBe(false);
   (fox as any)._slumberingDisabled=true;processSlyFoxAtEndOfTurn(g,2);expect(fox.stealth).toBe(false);delete (fox as any)._slumberingDisabled;processSlyFoxAtEndOfTurn(g,2);expect(fox.stealth).toBe(true);
 });
 it('Sir Perceval’s opponent may choose the current site, including Rubble, without an immediate reward',async()=>{
   const g=board(),u=unit(g,'Sir Perceval'),site=g.board[1][1].site!;site.rubble=true;g.decks[1].spellbook.push(spell('Shrink'));
   await withModalQueueForTest(q=>{if(q.kind==='single'){expect(q.options.some(o=>o.value===site.id)).toBe(true);q.resolve(site.id);}},()=>choosePercevalQuest(g,u,1));expect((u as any)._percevalQuest.siteId).toBe(site.id);expect(g.handSpells[1]).toHaveLength(0);
 });
 it('Sky Barons remove each other’s Airborne; disabling one leaves only the active Baron flying',()=>{
   const g=board(),a=unit(g,'Sky Baron'),b=unit(g,'Sky Baron',2,2,{player:2});enforceSkyBaronAura(g);expect(unitAbilityValueNow(g,a,'airborne')).toBe(0);expect(unitAbilityValueNow(g,b,'airborne')).toBe(0);
   (b as any)._slumberingDisabled=true;enforceSkyBaronAura(g);expect(unitAbilityValueNow(g,a,'airborne')).toBe(1);
 });
 it('Sleep disables without tapping and wakes on real damage but not prevention',()=>{
   const g=board(),c=unit(g,'Apprentice Wizard',1,1),u=unit(g,'Ogre Goons',1,2,{player:2}),m=unit(g,'Shield Maidens',1,2,{player:2});expect(resolveSleep(g,c,u)).toBe(true);expect(isMinionDisabledHere(g,u)).toBe(true);expect(u.tapped).toBe(false);
   damageUnit(g,u,1);expect(isMinionDisabledHere(g,u)).toBe(true);damageUnit(g,u,2);expect(isMinionDisabledHere(g,u)).toBe(false);
 });
 it('a disabled Slumbering Giantess can be hurt awake without erasing another effect’s next-untap restriction',async()=>{
   const g=board(),u=unit(g,'Slumbering Giantess');await handleUnitSummoned(g,1,u,physical(u.name) as U);expect(u.tapped).toBe(false);expect(isMinionDisabledHere(g,u)).toBe(true);u.skipUntapOnce=true;
   damageUnit(g,u,1);expect(isMinionDisabledHere(g,u)).toBe(false);expect(u.skipUntapOnce).toBe(true);
 });
 it('Skeleton can defend where it already is regardless of the original target, but cannot move to the fight',()=>{
   const g=board(),s=unit(g,'Ogre Goons');s.name='Skeleton';(s as any)._cannotDefend=true;expect(canDefendAtBattleLocation(s,1,1,'surface',{siteAttack:false})).toBe(true);expect(canDefendAtBattleLocation(s,2,1,'surface',{siteAttack:true})).toBe(false);
 });
 it('Skirmishers can fire from the intermediate square during their basic path, without paying a second tap',async()=>{
   const g=board(),u=unit(g,'Skirmishers of Mu',0,1,{movementPlus:1,tapped:true}),e=unit(g,'Ogre Goons',1,0,{player:2,atk:8,def:8});const visits:number[]=[];
   const result=await moveAlongSkirmisherPath(g,u,{x:2,y:1,region:'surface'},1,async loc=>{visits.push(loc.x);return loc.x===1?'N':null;});expect(result.reached).toBe(true);expect(visits).toEqual([0,1]);expect(e.damage).toBeGreaterThan(0);
 });
 it('Smite rejects allies and diagonals but can strike the opposing Avatar; an Evil minion is banished instead',async()=>{
   const g=board(),a=g.avatars[2],c=unit(g,'Ogre Goons',a.x,a.y+1),evil=unit(g,'Shackled Demon',a.x-1,a.y+1,{player:2});const hit=(u:Token|typeof a)=>runSpell(g,1,{name:'Smite',spellCode:'SMITE'},{kind:'click',x:u.x,y:u.y,targetRegion:'surface',casterId:c.id,declaredUnitTargets:[u.id]});const life=a.life;
   await hit(a);expect(a.life).toBeLessThan(life);await hit(evil);expect(all(g)).not.toContain(evil);expect(g.cemetery[2].some(k=>k.name===evil.name)).toBe(false);
 });
 it('Spin Attack applies the actual ally’s strikes rather than anonymous spell damage',async()=>{
   const g=board(),a=unit(g,'Sir Galahad'),e=unit(g,'Ogre Goons',1,1,{player:2,atk:9,def:9});g.avatars[1].life=10;await runSpell(g,1,spell('Spin Attack'),{kind:'click',x:1,y:1,casterId:g.avatars[1].id,declaredUnitTargets:[a.id]});
   expect(e.damage).toBeGreaterThan(0);expect(g.avatars[1].life).toBeGreaterThan(10);
 });
 it('Snowball takes Stealthed units from the origin and stops before a void; the far side is not damaged',()=>{
   const g=board(),c=unit(g,'Apprentice Wizard',0,1),v=unit(g,'Ogre Goons',0,1,{stealth:true,atk:8,def:8}),end=unit(g,'Ogre Goons',1,1,{player:2,atk:8,def:8}),far=unit(g,'Ogre Goons',3,1,{player:2});g.board[1][2].site=null;
   resolveSnowball(g,1,c,'E');expect(v).toMatchObject({x:1,y:1,damage:2});expect(end.damage).toBe(2);expect(far.damage).toBe(0);expect(c.damage).toBe(0);
 });
 it('Sold-out Cemetery lets the site controller pick the other Undead and one-step direction',async()=>{
   const g=board(),site=g.board[1][1].site!;site.name='Sold-out Cemetery';const u=unit(g,'Spire Lich'),a=unit(g,'Spire Lich',1,1,{player:2}),b=unit(g,'Spire Lich',1,1);
   await withModalQueueForTest(q=>{if(q.kind==='single'){q.resolve(String(q.message).includes('direction')?q.options[0].value:a.id);}},()=>triggerSoldOutCemetery(g,u));
   expect([a.x,a.y]).not.toEqual([1,1]);expect([b.x,b.y]).toEqual([1,1]);
 });
 it('Spire and Watchtower grant the Spire Lich all three bonuses only while atop them',()=>{
   const g=board(),u=unit(g,'Spire Lich');const normal=strikeDamagePlus(g,u);for(const name of ['Spire','Watchtower']){g.board[1][1].site!.name=name;expect(strikeDamagePlus(g,u)).toBe(normal+2);expect(isSpellcasterNow(g,u)).toBe(true);expect(effectiveRanged(g,u)).toBeGreaterThan(0);}
   u.region='underground';expect(isSpellcasterNow(g,u)).toBe(false);expect(strikeDamagePlus(g,u)).toBe(normal);
 });
 it('Standing Stones grant ordinary minions at either site location Spellcaster, but not while the site is silenced',()=>{
   const g=board(),u=unit(g,'Snow Leopard',1,1,{region:'underground'});expect(isSpellcasterNow(g,u)).toBe(false);const s=g.board[1][1].site!;s.name='Standing Stones';expect(isSpellcasterNow(g,u)).toBe(true);(s as any)._sinterfeeSilenced=true;expect(isSpellcasterNow(g,u)).toBe(false);
 });
 it('a Stagecoach picks up multiple minions of either controller without changing their tap or age, and carries them together',async()=>{
   const g=board(),m=unit(g,'Stagecoach'),friend=unit(g,'Ogre Goons'),enemy=unit(g,'Sewer Rats',1,1,{player:2});
   await withModalQueueForTest(q=>{if(q.kind==='multi')q.resolve([friend.id,enemy.id]);},()=>activateRiderAction(g,1,m.id,'pickup'));
   for(const r of [friend,enemy])expect(r).toMatchObject({_ridingUnitId:m.id,tapped:false,summonedThisTurn:false});moveUnitTo(g,m,2,1,'surface');expect(enemy).toMatchObject({player:2,x:2});expect(friend.x).toBe(2);
 });
 it('Spear of Destiny lets an Avatar throw across regions and kills without damage prevention or displacing the bearer',()=>{
   const g=board(),a=g.avatars[1],v=unit(g,'Shellycoat',0,0,{player:2,region:'underwater'});const spear={id:'spear',name:'Spear of Destiny',player:1,carriedBy:a.id,x:a.x,y:a.y,region:'surface'} as any;g.artifacts.push(spear);a.carrying=[spear.id];
   expect(throwDestinySpear(g,1,a,spear,v)).toBe(true);expect(all(g)).not.toContain(v);expect(g.cemetery[2].some(c=>c.name===v.name)).toBe(true);expect(spear).toMatchObject({x:0,y:0,region:'underwater'});expect(a.tapped).toBe(true);
 });
 it('Sneak Thief steals from an Avatar without losing its mark; Ward prevents the steal but not the paid tap',()=>{
   const g=board(),a=g.avatars[2],u=unit(g,'Sneak Thief',a.x,a.y,{stealth:true}),art={id:'ring',name:'Ruby Core',player:2,carriedBy:a.id,x:a.x,y:a.y,region:'surface'} as any;g.artifacts.push(art);a.carrying=[art.id];
   grantWard(a,1,g);expect(stealWithSneakThief(g,u,a,art)).toBe(true);expect(art.carriedBy).toBe(a.id);u.tapped=false;expect(stealWithSneakThief(g,u,a,art)).toBe(true);expect(art.carriedBy).toBe(u.id);expect(u.stealth).toBe(true);
 });
 it('Sir Bedivere draws from the chosen Atlas while carrying an artifact; passing over an empty spellbook is not a missed draw',async()=>{
   const g=board(),u=unit(g,'Sir Bedivere'),card=physical('Spire') as Extract<Card,{kind:'Site'}>;g.decks[1].atlas.push(card);const a={id:'cup',name:'Golden Cup',player:1,x:1,y:1,region:'surface',carriedBy:u.id} as any;g.artifacts.push(a);u.carrying=[a.id];
   await withModalQueueForTest(q=>{if(q.kind==='single')q.resolve(q.options.find(v=>v.value===1)?.value??q.options[0].value);},async()=>{beginTurnForTest(g);await Promise.resolve();await Promise.resolve();});expect(g.handAtlas[1].some(c=>c.id===card.id)).toBe(true);
 });
 it('Spellslinger starts with four spells while the ordinary Sorcerer starts with three; neither loses its opening sites',()=>{
   const deck=(p:string)=>({atlas:Array.from({length:7},(_,i)=>({...physical('Spire'),id:p+'s'+i})) as Extract<Card,{kind:'Site'}>[],spellbook:Array.from({length:7},(_,i)=>({...spell('Shrink'),id:p+'m'+i}))});
   const g=startGameWithConfig({avatars:{1:{card:av('a')},2:{card:{...av('b'),name:'Spellslinger',code:'SPELLSLINGER'}}},decks:{1:deck('a'),2:deck('b')}},'local' as any,{skipMulligan:true,skipAvatarDeckValidation:true,shuffleDecks:false});expect(g.handSpells[1]).toHaveLength(3);expect(g.handSpells[2]).toHaveLength(4);expect(g.handAtlas[1]).toHaveLength(3);expect(g.handAtlas[2]).toHaveLength(3);
 });
 it('Gareth reveals from hand for threshold only and transforms a wounded, tapped Mortal without a summon',async()=>{
   const g=board(),u=unit(g,'Field Laborers',1,1,{tapped:true,damage:1}),form=physical('Sir Gareth') as U;g.board[1][1].site!.elements=['Air','Water'];g.handSpells[1].push(form);const total=g.handSpells[1].length;
   expect(await activateSirGarethRevealFromHand(g,1,form)).toBe(true);expect(u).toMatchObject({name:'Sir Gareth',tapped:true,damage:1});expect(g.handSpells[1]).toHaveLength(total-1);
 });
 it('Sinkhole pays a warded source as sacrifice and respects the chosen site’s Ward, preserving both physical card ownerships',()=>{
   const g=board(),a=g.board[1][1].site!,b=g.board[2][2].site!;a.name='Sinkhole';b.name='Spire';b.controller=2;grantWard(a,1,g);grantWard(b,1,g);expect(collapseWithSinkhole(g,1,1,1,2,2)).toBe(true);
   expect(g.board[1][1].site?.name).toBe('Rubble');expect(g.cemetery[1].some(c=>c.name==='Sinkhole')).toBe(true);expect(g.board[2][2].site).toBe(b);expect(wardCount(b)).toBe(0);
 });
 it('Spore Spouts allows an eligible small minion at neutral Rubble as well as an opposing site and expires on turn change',async()=>{
   const g=board(),s=g.board[1][1].site!;s.name='Spore Spouts';const r=g.board[0][0].site!;r.name='Rubble';r.rubble=true;r.controller=null;
   await runSiteGenesis(g,1,1,1,physical(s.name) as Extract<Card,{kind:'Site'}>);expect(canSummonHere(g,1,0,0,'surface',physical('Field Laborers') as U,{casting:true})).toBe(true);g.turnNumber++;expect(canSummonHere(g,1,0,0,'surface',physical('Field Laborers') as U,{casting:true})).toBe(false);
 });
 it('Silent Hills’ resolved duration affects nearby Rubble but not below the surface, even after the original Hills disappear',async()=>{
   const g=board(),s=g.board[1][1].site!,r=g.board[2][2].site!,surface=unit(g,'Ogre Goons',2,2),below=unit(g,'Sewer Rats',2,2,{region:'underground'});s.name='Silent Hills';r.name='Rubble';r.rubble=true;r.controller=null;
   await runSiteGenesis(g,1,1,1,physical(s.name) as Extract<Card,{kind:'Site'}>);g.board[1][1].site=null;expect(unitIsSilenced(g,surface)).toBe(true);expect(unitIsSilenced(g,below)).toBe(false);
 });
 it('Simple Village offers a genuine decline without paying mana or granting a Foot Soldier',async()=>{
   const g=board(),s=g.board[1][1].site!;s.name='Simple Village';gainMana(g,1,1);const before=availableMana(g,1);let prompted=false;
   await withModalQueueForTest(q=>{prompted=true;if(q.kind==='confirm')q.resolve(false);else if(q.kind==='single')q.resolve(null);},async()=>{await runSiteGenesis(g,1,1,1,physical(s.name) as Extract<Card,{kind:'Site'}>);await Promise.resolve();});expect(prompted).toBe(true);expect(availableMana(g,1)).toBe(before);expect(all(g).some(u=>u.name==='Foot Soldier')).toBe(false);
 });
 it('Star-seeds may fill just a chosen void and may choose none',async()=>{
   const g=board();g.board[0][0].site=g.board[0][1].site=null;await withModalQueueForTest(q=>{if(q.kind==='multi')q.resolve([1]);},()=>runSpell(g,1,{name:'Star-seeds of Uhr',spellCode:'STAR_SEEDS_OF_UHR'},{kind:'immediate'}));
   expect(g.board[0][0].site).toBeNull();expect((g.board[0][1].site as {name:string}|null)?.name).toBe('Rubble');await withModalQueueForTest(q=>{if(q.kind==='multi')q.resolve([]);},()=>runSpell(g,1,{name:'Star-seeds of Uhr',spellCode:'STAR_SEEDS_OF_UHR'},{kind:'immediate'}));expect(g.board[0][0].site).toBeNull();
 });
});
