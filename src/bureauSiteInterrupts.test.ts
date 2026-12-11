import {describe,expect,it} from 'vitest';
import {spendMana} from './App';
import {activateElderRuins, activateGilmanHouse, availableMana, forcePlaceSite, handleUnitSummoned, replaceErsatzFromCollection, resolveAncientThaw, resolveMoveAndAttack, runPlacedSiteGenesisForTest, settleTriggeredWork, startGameForTest, withLiveGameProviderForTest, withModalQueueForTest,type Card,type Game,type Token} from './App';
import { grantUnitStealth, strikeDamagePlus, unitHasSubtype, unitThresholdHPPlus } from './App';
type Aura=Game['auras'][number];

type U=Extract<Card,{kind:'Unit'}>;
type S=Extract<Card,{kind:'Site'}>;
type Request=Parameters<Parameters<typeof withModalQueueForTest>[0]>[0];
function world(){
 const avatar=(id:string):Extract<Card,{kind:'Avatar'}>=>({id,name:'Sorcerer',kind:'Avatar',element:'Water',power:1,life:20,code:'SORCERER'});
 const g=startGameForTest({avatars:{1:{card:avatar('a')},2:{card:avatar('b')}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});
 g.turn=1;g.phase='Main';g.turnNumber=3;g.firstTurnSiteLock={1:false,2:false};
 for(const [y,row] of g.board.entries())for(const [x,c] of row.entries())c.site={id:`tile-${x}:${y}`,name:'Valley',type:'Site',controller:1,isWater:true,elements:['Water','Earth']};
 bureau(g,true);return g;
}
function bureau(g:Game,on:boolean){g.board[0][0].site!.name=on?'Bureau of Occult Control':'Plain';}
const csite=(name:string):S=>({id:name,name,kind:'Site',elements:['Water','Earth']});
const corpse=(name:string,id=name):U=>({id,name,kind:'Unit',element:'Earth',threshold:{},cost:1,power:2,spellcaster:false,subTypes:['Mortal']});
const artifact=(id:string):Extract<Card,{kind:'ArtifactCard'}>=>({id,name:'Blade of Thorns',kind:'ArtifactCard',subTypes:['Weapon'],cost:1});
function token(g:Game,name:string,x=1,y=1,props:Partial<Token>={}){const c=corpse(name);const t={...c,id:'t'+name,x,y,kind:'Token',region:'surface',carrying:[],player:1,tapped:false,damage:0,_srcCard:c,...props} as Token;
 g.board[y][x].units.push(t);return t;}
async function effect(g:Game,choose:(r:Request)=>void,run:()=>unknown,live=()=>g){await withLiveGameProviderForTest(live,()=>withModalQueueForTest(choose,async()=>{
 await settleTriggeredWork(g,run);await new Promise<void>(resolve=>setImmediate(resolve));}));}
function gen(g:Game,name:string){g.board[1][1].site!.name=name;return runPlacedSiteGenesisForTest(g,1,1,1,csite(name));}
function summons(g:Game,t:Token){return handleUnitSummoned(g,1,t,(t as any)._srcCard);}
function chooseBureau(r:Request,pay:boolean){if(r.kind!=='confirm'||r.title!=='Bureau of Occult Control')throw Error(r.title);r.resolve(pay);}
const charged=(g:Game)=>g.log.filter(s=>s.includes('Bureau of Occult Control taxes')).length;


describe('declared collection casts: an actual Enchantress reaction precedes the minion entering',()=>{
 for(const source of ['Ancient Thaw','Troubled Town','Elder Ruins'] as const)it.each([true,false])(source+' — pre-resolution fee is fixed (Bureau initially %s)',async active=>{
   const g=world();bureau(g,active);g.avatars[1].name='Enchantress';g.board[1][1].site!.name=source;
   const c=corpse(source==='Ancient Thaw'?'Alpha Test Beast':source==='Troubled Town'?'Serava Townsfolk':'Shoggoth');
   if(source==='Ancient Thaw')Object.assign(c,{subTypes:['Beast'],setName:'Alpha'});
   if(source==='Elder Ruins'){Object.assign(c,{submerge:true});token(g,'Sacrifice');}
   g.decks[1].collection=[c];g.auras.push({id:'aura',kind:'Aura',name:'Test Aura',player:1,cost:1,shape:'single',element:'Earth',threshold:{},anchor:{x:4,y:1}} as Aura);
   let reacted=false,state=g;const start=availableMana(g,1);
   await effect(g,r=>{
     if(r.kind==='confirm'&&r.title==='Enchantress'){
       reacted=true;expect(charged(g)).toBe(active?1:0);expect(availableMana(g,1)).toBe(start-1-(active?2:0));
       expect(g.decks[1].collection).toEqual([]);expect(g.board[1][1].units.some(t=>t.name===c.name)).toBe(false);
       // Adversarial state change at a real response point; the response *itself* is aura animation.
       state=structuredClone(g);bureau(state,!active);r.resolve(true);
     }else if(r.kind==='single')r.resolve(r.options[0].value);else throw Error(r.title);
   },()=>source==='Ancient Thaw'?resolveAncientThaw(g,1,1,1):source==='Elder Ruins'?activateElderRuins(g,1,1,1):gen(g,source),()=>state);
   expect(reacted).toBe(true);expect(charged(state)).toBe(active?1:0);expect(state.board[1][1].units.some(t=>t.name===c.name)).toBe(true);
   expect(state.board[1][4].units.some(t=>t.name==='Test Aura')).toBe(true);
 });
});
describe('replacement / action declarations at the actual zone-choice boundary',()=>{
 it('a real intervening defender prevents Dame Britomart declaring a replacement or spending Bureau access',async()=>{
   const g=world(),u=token(g,'Dame Britomart',2,3),defender=token(g,'Guard',1,2,{player:2,def:5,atk:2});
   const dead=corpse('Dead Mortal');g.cemetery[1]=[dead];g.board[2][2].site!.controller=2;let defended=false;
   await effect(g,r=>{
     if(r.kind==='single'&&r.title.endsWith('Choose Attack'))r.resolve(r.options.find(o=>o.label.includes('Attack Site'))!.value);
     else if(r.kind==='multi'&&r.title==='Defend'){const opt=r.options.find(o=>o.label.includes(defender.name));defended=!!opt;r.resolve(opt?[opt.value]:[]);}
     else if(r.kind==='confirm')r.resolve(true);else throw Error(r.title);
   },()=>resolveMoveAndAttack(g,1,u.id,{x:2,y:2,region:'surface'}));
   expect(defended).toBe(true);expect(charged(g)).toBe(0);expect(g.cemetery[1]).toContain(dead);expect(g.avatars[2].life).toBe(20);
 });
 it.each(['paid','gone','cancel','stale'] as const)('Ersatz Platz, %s',async mode=>{
   const g=world();g.board[1][1].site!.name='Ersatz Platz';g.avatars[1].tapped=false;
   const offer={...csite('Foothills'),rarity:'Exceptional' as const};g.decks[1].collection=[offer];
   let done=false;await effect(g,r=>{if(r.kind!=='single')throw Error(r.title);expect(charged(g)).toBe(0);
     if(mode==='gone')bureau(g,false);if(mode==='stale')g.board[1][1].site!.id='replacement';
     r.resolve(mode==='cancel'?null:offer.id);},async()=>{done=await replaceErsatzFromCollection(g,1,1,1);});
   expect(done).toBe(mode==='paid'||mode==='gone');expect(charged(g)).toBe(mode==='paid'?1:0);
   expect(g.decks[1].collection).toEqual(done?[]:[offer]);
 });
 it.each(['paid','cancel','stale','late'] as const)('Gilman House second choice holds both original physical cards: %s',async mode=>{
   const g=world();g.board[1][1].site!.name='Gilman House';const old=token(g,'Original',1,1,{player:2});
   const a=corpse('Horrible Hybrids','h1'),b=corpse('Horrible Hybrids','h2');g.decks[1].collection=[a,b];if(mode==='late')bureau(g,false);
   let done=false;await effect(g,r=>{if(r.kind!=='single')throw Error(r.title);expect(charged(g)).toBe(0);
     if(mode==='late')bureau(g,true);if(mode==='stale')g.board[1][1].units=[];
     r.resolve(mode==='cancel'?null:b.id);},async()=>{done=await activateGilmanHouse(g,1,1,1);});
   expect(done).toBe(mode==='paid'||mode==='late');expect(charged(g)).toBe(done?1:0);
   expect(g.decks[1].collection).toEqual(done?[a]:[a,b]);if(done){expect(old.name).toBe(b.name);expect(g.banished[2][0].name).toBe('Original');}
 });
 it.each(['current', 'older saved game'] as const)('keeps Redmane Hyena’s earned power and Demon type through Gilman House (%s)', async version => {
   const g = world();
   bureau(g, false);
   g.board[1][1].site!.name = 'Gilman House';
   const hyena = token(g, 'Redmane Hyena', 1, 1, { power: 4, atk: 4, def: 4, subTypes: ['Beast'] });
   g.cemetery[2] = [{ ...corpse('Demon meal'), subTypes: ['Demon'] }];
   g.decks[1].collection = [{ ...corpse('Horrible Hybrids'), power: 3, subTypes: ['Monster'] }];
   Object.assign(g, { _cpuPlayerIds: [1] });
   await settleTriggeredWork(g, () => summons(g, hyena));
   expect([strikeDamagePlus(g, hyena), unitThresholdHPPlus(g, hyena)]).toEqual([6, 6]);
   if (version === 'older saved game') {
     delete hyena._redmanePowerBonus;
     Object.assign(hyena, { power: 6, atk: 6, def: 6 });
   }
   expect(grantUnitStealth(g, hyena)).toBe(true);
   Object.assign(hyena, { damage: 1, tapped: true, summonedThisTurn: false });

   expect(await activateGilmanHouse(g, 1, 1, 1)).toBe(true);
   expect(hyena).toMatchObject({ name: 'Horrible Hybrids', damage: 1, tapped: true, summonedThisTurn: false, power: 3 });
   expect([strikeDamagePlus(g, hyena), unitThresholdHPPlus(g, hyena)]).toEqual([5, 5]);
   expect(unitHasSubtype(g, hyena, 'Demon')).toBe(true);
   expect(unitHasSubtype(g, hyena, 'Monster')).toBe(true);
   expect(unitHasSubtype(g, hyena, 'Beast')).toBe(false);
   expect(hyena.stealth).toBe(true);
 });
 it('does not charge for Gilman House when the only minion cannot be transformed', async () => {
   const g = world();
   g.board[1][1].site!.name = 'Gilman House';
   const protectedMinion = token(g, 'The Doom of Dilmun');
   Object.assign(protectedMinion, { _srcCard: { ...corpse(protectedMinion.name), text: "Can't be banished, destroyed, or modified." } });
   const hybrid = corpse('Horrible Hybrids');
   g.decks[1].collection = [hybrid];
   const before = availableMana(g, 1);
   expect(await activateGilmanHouse(g, 1, 1, 1)).toBe(false);
   expect(availableMana(g, 1)).toBe(before);
   expect(g.decks[1].collection).toEqual([hybrid]);
 });
 it.each(['paid','decline','skip summon','stale Lady','stale corpse','add','remove','empty'] as const)('Lady of the Lake declares its access before its optional summon: %s',async mode=>{
   const g=world(),t=token(g,'The Lady of the Lake'),a=corpse('Mortal');g.cemetery[1]=mode==='empty'?[]:[a];if(mode==='add')bureau(g,false);
   const before=availableMana(g,1);let fees=0,picks=0;const chargedFee=!['add','empty','decline'].includes(mode)?2:0;
   await effect(g,r=>{
     if(r.kind==='confirm'){fees++;chooseBureau(r,mode!=='decline');return;}
     if(r.kind!=='single')throw Error(r.title);picks++;expect(before-availableMana(g,1)).toBe(chargedFee);
     if(mode==='add'||mode==='remove')bureau(g,mode==='add');
     if(mode==='stale Lady')g.board[1][1].units=[];if(mode==='stale corpse')g.cemetery[1]=[corpse('Different original')];
     r.resolve(mode==='skip summon'?null:a.id);
   },()=>summons(g,t));
   const ok=['paid','add','remove'].includes(mode);expect(fees).toBe(['add','empty'].includes(mode)?0:1);expect(picks).toBe(['decline','empty'].includes(mode)?0:1);
   expect(charged(g)).toBe(chargedFee?1:0);expect(before-availableMana(g,1)).toBe(chargedFee);expect(g.board[1][1].units.some(u=>u.name===a.name)).toBe(ok);
   expect(g.decks[1].spellbook.some(c=>c.name===t.name)).toBe(ok);if(mode==='stale corpse')expect(g.cemetery[1][0].name).toBe('Different original');
 });
 it.each(['paid','decline','shortfall','stale'] as const)('Dame Britomart: unopposed site attack substitutes only at a legal funded declaration: %s',async mode=>{
   const g=world(), u=token(g,'Dame Britomart',2,3),a=corpse('Dead Mortal');g.cemetery[1]=[a];g.board[2][2].site!.controller=2;
   await effect(g,r=>{
     if(r.kind==='single' && r.title==='Dame Britomart'){
       expect(charged(g)).toBe(0);if(mode==='stale')g.cemetery[1]=[];if(mode==='shortfall')spendMana(g,1,availableMana(g,1));
       r.resolve(mode==='decline'?null:a.id);
     }else if(r.kind==='single'&&r.title.endsWith('Choose Attack'))r.resolve(r.options.find(o=>o.label.includes('Attack Site'))?.value);
     else if(r.kind==='multi')r.resolve([]);else if(r.kind==='confirm')r.resolve(true);else throw Error(r.title);
   },()=>resolveMoveAndAttack(g,1,u.id,{x:2,y:2,region:'surface'}));
   expect(charged(g)).toBe(mode==='paid'?1:0);expect(g.avatars[2].life).toBe(mode==='paid'?20:18);
   expect(g.board[2][2].units.some(t=>t.name===a.name)).toBe(mode==='paid');
 });
});
describe('Genesis: fee when entering the storyline; physical zone revalidated on resolution',()=>{
 for(const source of ['Battlefield','Scavenging Fiend'] as const)it.each(['pay','decline','lost card','new Bureau'] as const)(source+' — %s',async mode=>{
   const g=world();const c=artifact('weapon');g.cemetery[2]=[c];if(mode==='new Bureau')bureau(g,false);
   let selected=false;await effect(g,req=>{
     if(req.kind==='confirm')return chooseBureau(req,mode!=='decline');
     if(req.kind!=='single'||req.title!==source)throw Error(req.title);
     selected=true;expect(req.allowCancel).toBe(false);expect(charged(g)).toBe(mode==='new Bureau'?0:1);
     if(mode==='lost card')g.cemetery[2]=[];else bureau(g,mode==='new Bureau');req.resolve(req.options[0].value);
   },()=>source==='Battlefield'?gen(g,source):summons(g,token(g,source,1,1,{region:'underground'})));
   expect(selected).toBe(mode!=='decline');expect(charged(g)).toBe(mode==='decline'||mode==='new Bureau'?0:1);
   expect(g.artifacts.filter(a=>(a as any)._srcCard?.id===c.id)).toHaveLength(mode==='pay'||mode==='new Bureau'?1:0);
   if(g.artifacts.length)expect(g.artifacts[0].region).toBe(source==='Battlefield'?'surface':'underground');
 });
 for(const name of ['Pillar of Zeiros','Plague Pits'] as const)it.each([true,false])(name+' — suspend before banishment and use one paid permission (%s)',async pay=>{
   const g=world();g.avatars[1].life=10;const a=corpse('a'),b=corpse('b'),c=corpse('c');
   g.cemetery[1]=[a];g.cemetery[2]=[b,c];let times=0;
   await effect(g,r=>{times++;expect(g.cemetery[1]).toEqual([a]);expect(g.cemetery[2]).toEqual([b,c]);chooseBureau(r,pay);},()=>gen(g,name));
   expect(times).toBe(1);expect(charged(g)).toBe(pay?1:0);expect(g.banished[1].map(c=>c.id)).toEqual(pay?['a']:[]);
   expect(g.banished[2].map(c=>c.id).sort()).toEqual(pay?['b','c']:[]);expect(g.avatars[1].life).toBe(name==='Pillar of Zeiros'&&pay?13:10);
 });
 it.each([true,false])("Orpheus' Crossing keeps the independent Death's Door effect if access is refused (%s)",async pay=>{
   const g=world(),a=corpse('ours'),b=corpse('theirs');g.cemetery[1]=[a];g.cemetery[2]=[b];
   await effect(g,r=>{if(r.kind==='confirm')return chooseBureau(r,pay);
     if(r.kind==='alert'){r.resolve();return;}
     if(r.kind!=='single')throw Error(r.title);
     expect(g.avatars[1].deathsDoor).toBe(true);expect(r.allowCancel).toBe(false);expect(charged(g)).toBe(1);
     bureau(g,false);r.resolve(r.options.find(o=>o.label.includes('theirs'))!.value);},()=>gen(g,"Orpheus' Crossing"));
   expect(g.avatars[1].deathsDoor).toBe(true);expect(g.cemetery[1]).toEqual([a]);expect(charged(g)).toBe(pay?1:0);
   if(pay)expect(g.board[1][1].units[0]).toMatchObject({name:b.name,player:1,_ownerPid:2});else expect(g.cemetery[2]).toEqual([b]);
 });
 for(const name of ['Funeral Pyre','Carrion Beetles'] as const)
 it.each(['accept','decline','add','remove','stale','blocked later','empty','only protected','insufficient','double'] as const)(name+' pays a single access before choosing its cemetery and physical cards: %s',async mode=>{
   const g=world(),t=name==='Carrion Beetles'?token(g,name):null,own=corpse('own'),one=corpse('one'),two=corpse('two'),three=corpse('three'),four=corpse('four');
   g.cemetery[1]=['empty','only protected'].includes(mode)?[]:[own];g.cemetery[2]=mode==='empty'?[]:[one,two,three,four];
   // Alter protection later without also transferring a mana-providing site.
   g.board[0][2].site!.controller=2;
   if(mode==='only protected')Object.assign(g.board[0][2].site!,{name:'Wormelow Tump',controller:2});
   if(mode==='add')bureau(g,false);if(mode==='double')g.board[0][1].site!.name='Bureau of Occult Control';
   if(mode==='insufficient')spendMana(g,1,availableMana(g,1)-1);
   const initial=availableMana(g,1),free=['empty','only protected','insufficient','decline','add'].includes(mode),expected=free?0:mode==='double'?4:2;
   let offered=0,owners=0,picks=0;
   await effect(g,r=>{
     if(r.kind==='confirm'){offered++;expect(r.message).toContain(mode==='double'?'(4)':'(2)');chooseBureau(r,mode!=='decline');return;}
     expect(charged(g)).toBe(expected?1:0);expect(initial-availableMana(g,1)).toBe(expected);
     if(r.kind==='single'){
       owners++;if(mode==='add'||mode==='remove')bureau(g,mode==='add');r.resolve(2);return;
     }
     if(r.kind!=='multi')throw Error(r.title);picks++;expect(r.allowEmpty).toBe(name==='Funeral Pyre');
     if(mode==='stale')g.cemetery[2].splice(0,1,corpse('not selected'));
     if(mode==='blocked later')Object.assign(g.board[0][2].site!,{name:'Wormelow Tump',controller:2});
     r.resolve([one.id,two.id,three.id]);
   },()=>t?summons(g,t):gen(g,name));
   const hadAccess=!['decline','empty','only protected','insufficient'].includes(mode);
   expect(offered).toBe(['add','empty','only protected','insufficient'].includes(mode)?0:1);expect(owners).toBe(hadAccess?1:0);expect(picks).toBe(hadAccess?1:0);
   expect(charged(g)).toBe(expected?1:0);expect(initial-availableMana(g,1)).toBe(expected);
   expect(g.banished[2].map(c=>c.id)).toEqual(!hadAccess||mode==='blocked later'?[]:mode==='stale'?[two.id,three.id]:[one.id,two.id,three.id]);
   if(mode==='stale')expect(g.cemetery[2].map(c=>c.id)).toEqual(['not selected',four.id]);
 });
 it.each(['accept','cancel','stale'] as const)('Bone Rabble: each physical optional trigger is declared separately: %s',async mode=>{
   const g=world();const one=corpse('Bone Rabble','one'),two=corpse('Bone Rabble','two');g.cemetery[1]=[one,two];let count=0;
   await effect(g,r=>{if(r.title!=='Bone Rabble'||r.kind!=='confirm')throw Error(r.title);
     count++;if(count===1){if(mode==='stale')g.cemetery[1].shift();r.resolve(mode!=='cancel');}else r.resolve(false);
   },()=>forcePlaceSite(g,1,1,1,csite('Earth Hamlet')));
   expect(count).toBe(2);expect(charged(g)).toBe(mode==='accept'?1:0);expect(g.board[1][1].units.filter(u=>u.name==='Bone Rabble')).toHaveLength(mode==='accept'?1:0);
 });
});
