import {describe,it,expect} from 'vitest';
import {startGameForTest,applyLandDeedControl,availableMana,threshold,moveUnitTo,setArtifactCarrier,resolveMoveAndAttack,withModalQueueForTest,destroyArtifact,spendMana,type Game,type Card,type Token,type Artifact} from './App';
const av=(id:string):Extract<Card,{kind:'Avatar'}>=>({id,kind:'Avatar',name:'Sorcerer',code:'SORCERER',element:'Earth',power:1,life:20});
function board(){const g=startGameForTest({avatars:{1:{card:av('a')},2:{card:av('b')}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});g.phase='Main';g.turn=1;g.turnNumber=3;g.firstTurnSiteLock={1:false,2:false};
 for(const [y,row] of g.board.entries())for(const [x,c] of row.entries())c.site={id:`s${x}:${y}`,type:'Site',name:'Plain',controller:1,isWater:false,elements:['Earth']};return g;}
const card=(name:string,plus:Partial<Extract<Card,{kind:'Unit'}>>={}):Extract<Card,{kind:'Unit'}>=>({name,id:name,kind:'Unit',element:'Earth',power:12,cost:1,threshold:{},spellcaster:false,...plus});
function unit(g:Game,name:string,x=1,y=1,plus:Partial<Token>={}){const c=card(name),t={...c,_srcCard:c,id:'u-'+name,name,x,y,region:'surface',kind:'Token',player:1,damage:0,carrying:[],tapped:false,summonedThisTurn:false,...plus} as Token;g.board[y][x].units.push(t);return t;}
function deed(g:Game,u:Token,x=u.x,y=u.y){
  const art:Artifact={id:'deed',kind:'Artifact',name:'Land Deed',region:u.region,x,y,carriedBy:u.id,owner:u.player,player:u.player};
  g.artifacts.push(art);u.carrying.push(art.id);return art;
}
describe('Land Deed: real control, not printed mana on Rubble',()=>{
 it('immediately makes mana/affinity usable and restores the previous neutral owner when dropped, without resetting spent mana',()=>{
   const g=board(),s=g.board[1][1].site!,u=unit(g,'Bearer');s.controller=null;s.elements=['Air'];const baseline=availableMana(g,1);const a=deed(g,u);
   expect(availableMana(g,1)).toBe(baseline+1);expect(s.controller).toBe(1);expect(threshold(g,1).Air).toBe(1);spendMana(g,1,1);setArtifactCarrier(g,a,null);
   expect(availableMana(g,1)).toBe(baseline-1);expect(s.controller).toBe(null);expect(threshold(g,1).Air??0).toBe(0);
 });
 it('a size-2×2 bearer controls only the Deed’s offset square, and keeps the same offset on walking',()=>{
   const g=board(),u=unit(g,'Mountain Giant',0,1,{size2x2:true} as Partial<Token>);(u as any)._multiTileLocations=[[0,1],[1,1],[0,2],[1,2]].map(([x,y])=>({x,y,region:'surface'}));
   for(const row of g.board)for(const c of row)c.site!.controller=2;
   const a=deed(g,u,1,2);applyLandDeedControl(g);expect(g.board.flat().filter(c=>c.site?.controller===1).map(c=>c.site!.id)).toEqual(['s1:2']);
   expect(moveUnitTo(g,u,1,1,'surface',{sourceUnit:u})).toBe(true);expect([a.x,a.y]).toEqual([2,2]);expect(g.board.flat().filter(c=>c.site?.controller===1).map(c=>c.site!.id)).toEqual(['s2:2']);
   destroyArtifact(g,a);availableMana(g,1);expect(g.board.flat().every(c=>c.site?.controller===2)).toBe(true);
 });
 it('an actual attack on controlled Rubble costs the bearer’s Avatar life, never produces mana/threshold, and restores neutrality on departure',async()=>{
   const g=board(),s=g.board[1][2].site!,u=unit(g,'Buried bearer',2,1,{region:'underground',burrowing:true,player:2});Object.assign(s,{name:'Rubble',rubble:true,controller:null,elements:[]});
   const a=deed(g,u),av=g.avatars[2],attacker=unit(g,'Sieger',2,2,{power:3});g.turn=2;const before=availableMana(g,2);applyLandDeedControl(g);expect([s.controller,availableMana(g,2),threshold(g,2).Earth??0]).toEqual([2,before,0]);g.turn=1;
   await withModalQueueForTest(q=>{if(q.kind==='confirm')q.resolve(q.title!=='Defend');if(q.kind==='single')q.resolve(q.options.find(o=>String(o.label).toLowerCase().includes('site'))?.value??q.options[0].value);if(q.kind==='multi')q.resolve([]);},
     ()=>resolveMoveAndAttack(g,1,attacker.id,{x:2,y:1,region:'surface'}));
   expect(av.life,g.log.join(' / ')).toBe(17);expect(s.controller).toBe(2);setArtifactCarrier(g,a,null);applyLandDeedControl(g);expect(s.controller).toBe(null);
 });
});
