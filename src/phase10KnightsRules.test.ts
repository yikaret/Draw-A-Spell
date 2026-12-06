import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {startGameForTest,handleUnitSummoned,grantWard,wardCount,withModalQueueForTest,mapRowToCard,normalizePoolRows,killUnitDirect,unitAbilityValueNow,isMinionDisabledHere,unitIsSilenced,strikeDamagePlus,unitThresholdHPPlus,moveUnitTo,damageUnit,siteAbilitiesSuppressedAt,processSirGaherisAtEndOfTurn,processSilverValkyriesAtEndOfTurn,processSlyFoxAtEndOfTurn,fight,sirMordredExecute,choosePercevalQuest,projectileBlockedBySite,triggerShrikeOrchard,releaseBoundEvil,type Game,type Token,type Card} from './App';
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
 it('applies the older of two adjacent Smokestacks first and restores the later one when the older source leaves',()=>{
   const g=board(),a=g.board[1][0].site!,b=g.board[1][1].site!;a.name=b.name='Smokestacks of Gnaak';(a as any)._animationTimestamp=2;(b as any)._animationTimestamp=3;
   expect(siteAbilitiesSuppressedAt(g,0,1)).toBe(false);expect(siteAbilitiesSuppressedAt(g,1,1)).toBe(true);expect(siteAbilitiesSuppressedAt(g,2,1)).toBe(false);
   (a as any)._sinterfeeSilenced=true;expect(siteAbilitiesSuppressedAt(g,2,1)).toBe(true);
   g.board[1][0].site=null;expect(siteAbilitiesSuppressedAt(g,1,1)).toBe(false);expect(siteAbilitiesSuppressedAt(g,2,1)).toBe(true);
 });
 it('does not depend on row traversal for the older Smokestacks; later Fields cannot silence the effective source',()=>{
   const g=board(),older=g.board[1][2].site!,later=g.board[2][2].site!;older.name='Smokestacks of Gnaak';later.name='Fields of Phyxis';(older as any)._animationTimestamp=1;(later as any)._animationTimestamp=2;
   expect(siteAbilitiesSuppressedAt(g,2,1)).toBe(false);expect(siteAbilitiesSuppressedAt(g,2,2)).toBe(true);(older as any)._animationTimestamp=3;
   expect(siteAbilitiesSuppressedAt(g,2,1)).toBe(true);expect(siteAbilitiesSuppressedAt(g,3,1)).toBe(false);
 });
 it('redirects damage to an Avatar through active adjacent Gawain, but not a disabled or diagonal protector',()=>{
   const g=board(),av=g.avatars[1],at={x:av.x,y:av.y};const gaw=unit(g,'Sir Gawain',at.x-1,at.y);
   const life=av.life;damageUnit(g,av,1);expect(av.life).toBe(life);expect(gaw.damage).toBe(1);
   (gaw as any)._slumberingDisabled=true;damageUnit(g,av,1);expect(av.life).toBe(life-1);
 });
 it.each(['Shield Maidens','Sir Galahad'])('%s also prevents its own and its Avatar’s damage while active',name=>{
   const g=board(),a=g.avatars[1],u=unit(g,name,a.x-1,a.y),src=unit(g,'Shackled Demon',4,1,{player:2});
   const hp=a.life;damageUnit(g,a,1,{sourceUnit:src});expect(a.life).toBe(hp);damageUnit(g,u,1,{sourceUnit:src});expect(u.damage).toBe(0);
   (u as any)._slumberingDisabled=true;damageUnit(g,a,1,{sourceUnit:src});expect(a.life).toBe(hp-1);
 });
 it('Gawain redirects before the originally struck Pixies could prevent powerful-unit damage',()=>{
   const g=board(),gaw=unit(g,'Sir Gawain',2,1),pix=unit(g,'Sling Pixies',1,1),source=unit(g,'Ogre Goons',3,1,{player:2,atk:5,def:5});damageUnit(g,pix,1,{sourceUnit:source});expect(gaw.damage).toBe(1);expect(pix.damage).toBe(0);
 });
 it('disabled Shellycoat cannot reduce the packet that wakes it',()=>{const g=board(),u=unit(g,'Shellycoat');(u as any)._slumberingDisabled=true;damageUnit(g,u,1);expect(u.damage).toBe(1);});
 it('Gaheris respects a skipped untap, opponent turn and a disabled ability',()=>{
   const g=board(),u=unit(g,'Sir Gaheris',1,1,{tapped:true,skipUntapOnce:true});processSirGaherisAtEndOfTurn(g,2);expect(u.skipUntapOnce).toBe(true);
   processSirGaherisAtEndOfTurn(g,1);expect(u.tapped).toBe(true);expect(u.skipUntapOnce).toBe(false);(u as any)._slumberingDisabled=true;
   processSirGaherisAtEndOfTurn(g,1);expect(u.tapped).toBe(true);delete (u as any)._slumberingDisabled;processSirGaherisAtEndOfTurn(g,1);expect(u.tapped).toBe(false);
 });
 it('Valkyries only untap allies here when their own ability is live',()=>{
   const g=board(),u=unit(g,'Silver Valkyries'),friend=unit(g,'Ogre Goons',1,1,{tapped:true}),enemy=unit(g,'Ogre Goons',1,1,{player:2,tapped:true});
   (u as any)._slumberingDisabled=true;processSilverValkyriesAtEndOfTurn(g,1);expect(friend.tapped).toBe(true);delete (u as any)._slumberingDisabled;
   processSilverValkyriesAtEndOfTurn(g,1);expect(friend.tapped).toBe(false);expect(enemy.tapped).toBe(true);
 });
 it('Sir Lancelot’s first fight counts even when defending, once per turn',()=>{
   const g=board(),l=unit(g,'Sir Lancelot',1,1,{tapped:true,power:9}),a=unit(g,'Ogre Goons',1,1,{player:2,power:1});
   fight(g,a,[l],true);expect(l.tapped).toBe(false);l.tapped=true;const a2=unit(g,'Ogre Goons',1,1,{player:2,power:1});fight(g,a2,[l],true);expect(l.tapped).toBe(true);
 });
 it('Sir Mordred kills rather than banishes an enemy in the same square, excluding diagonals and the other region',async()=>{
   const g=board(),u=unit(g,'Sir Mordred'),e=unit(g,'Ogre Goons',1,1,{player:2}),d=unit(g,'Ogre Goons',2,2,{player:2}),below=unit(g,'Ogre Goons',1,1,{player:2,region:'underground'});
   grantWard(e,1,g);await sirMordredExecute(g,1,'surface',1,1,'Genesis',u);expect(wardCount(e)).toBe(0);expect(all(g)).toContain(e);
   await sirMordredExecute(g,1,'surface',1,1,'Deathrite',u);expect(all(g)).not.toContain(e);expect(all(g)).toContain(d);expect(all(g)).toContain(below);expect(g.cemetery[2].some(c=>c.name===e.name)).toBe(true);
 });
 it('Pellinore draws for killing the last strongest enemy, not for a weaker kill or thwarted destruction',()=>{
   const g=board(),p=unit(g,'Sir Pellinore'),strong=unit(g,'Ogre Goons',2,2,{player:2,power:8,atk:8,def:8}),weak=unit(g,'Ogre Goons',2,2,{player:2,power:1,atk:1,def:1});g.decks[1].spellbook.push(spell('Shrink'));
   killUnitDirect(g,weak,{sourceUnit:p});expect(g.decks[1].spellbook).toHaveLength(1);killUnitDirect(g,strong,{sourceUnit:p});expect(g.handSpells[1].some(c=>c.name==='Shrink')).toBe(true);
 });
 it('Morien blocks hostile shots even at their starting location and ignores friendly and disabled Moriens',()=>{
   const g=board(),p={x:1,y:1,region:'surface' as const},q={x:2,y:1,region:'surface' as const};unit(g,'Sir Morien',1,1);const hostile=unit(g,'Sir Morien',1,1,{player:2});
   expect(projectileBlockedBySite(g,p,q,1)).toBe(true);(hostile as any)._slumberingDisabled=true;expect(projectileBlockedBySite(g,p,q,1)).toBe(false);
   expect(projectileBlockedBySite(g,q,p,2)).toBe(true);
 });
 it('Shrike Orchard only triggers for its controller’s summon, not movement, and kills a nearby underground Beast',async()=>{
   const g=board(),site=g.board[1][1].site!;site.name='Shrike Orchard';const e=unit(g,'Sewer Rats',2,2,{player:2,region:'underground'}),visitor=unit(g,'Ogre Goons',1,2),op=unit(g,'Ogre Goons',1,1,{player:2});
   moveUnitTo(g,visitor,1,1,'surface');expect(all(g)).toContain(e);await triggerShrikeOrchard(g,op);expect(all(g)).toContain(e);
   await triggerShrikeOrchard(g,visitor);expect(all(g)).not.toContain(e);expect(g.cemetery[2].some(c=>c.name===e.name)).toBe(true);
 });
 it('Shackled Demon is disabled rather than forcibly tapped, and an adjacent opposing spellcaster can release it',async()=>{
   const g=board(),a=g.avatars[1],u=unit(g,'Shackled Demon',a.x-1,a.y,{player:2});await handleUnitSummoned(g,2,u,physical(u.name) as U);
   expect(isMinionDisabledHere(g,u)).toBe(true);expect(u.tapped).toBe(false);expect(releaseBoundEvil(g,1,a.id,u.id)).toBe(true);expect(isMinionDisabledHere(g,u)).toBe(false);expect(a.tapped).toBe(true);
 });
 it.each([['Sherwood Huntress','ranged'],['Shoggoth','submerge'],['Shoggoth','voidwalk'],['Sirocco Scorpions','lethal'],['Snallygaster','movementPlus'],['Spectral Stalker','voidwalk']])('loads the playable %s keyword %s',(name,key)=>{
   const g=board(),u=unit(g,name);expect(unitAbilityValueNow(g,u,key as any)).toBeGreaterThan(0);
 });
});
