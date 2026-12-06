import {expect,it} from 'vitest';
import {availableMana,beginCastFromHand,beginCastFromCemetery,beginExternalSpell,grantWard,startGameForTest,triggerCaptainBaldassare,wardCount,withModalQueueForTest,type Card,type Game,type Token} from './App';
type Magic=Extract<Card,{kind:'Spell'}>;
function board(){
 const avatar:Extract<Card,{kind:'Avatar'}>={id:'a',kind:'Avatar',name:'Sorcerer',power:1,life:20,element:'Earth',code:'SORCERER'};
 const g=startGameForTest({avatars:{1:{card:avatar},2:{card:{...avatar,id:'b'}}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});
 Object.assign(g,{turn:1,phase:'Main',turnNumber:5,firstTurnSiteLock:{1:false,2:false},viewRegion:'surface'});
 g.board.forEach((row,y)=>row.forEach((c,x)=>{c.site={id:x+':'+y,type:'Site',name:'Valley',controller:1,isWater:false,elements:['Fire','Earth']};}));return g;
}
function token(g:Game,name:string,x:number,y:number,p:1|2,extra:Partial<Token>={}){
 const u:Token={id:name,kind:'Token',name,player:p,x,y,region:'surface',element:'Earth',power:10,def:10,damage:0,carrying:[],tapped:false,...extra};g.board[y][x].units.push(u);return u;
}
function magic(name:string):Magic{return {id:'physical',kind:'Spell',name,element:name==='Heat Ray'?'Fire':'Earth',cost:3,threshold:{}};}
function setup(name:string,source:'hand'|'plunder'){
 const g=board(),card=magic(name);
 if(source==='plunder'){const cap=token(g,'Captain Baldassare',0,2,1);g.decks[2].spellbook.push(card);triggerCaptainBaldassare(g,cap,2);}
 else g.handSpells[1]=[card];
 const orb={id:'orb',kind:'Artifact' as const,name:"Orb of Ba'al Berith",player:2 as const,owner:2 as const,region:'surface' as const,x:3,y:3};
 g.artifacts.push(orb);
 return {g,card,cast:async()=>{if(source==='plunder')expect(await beginExternalSpell(g,1,card.id,'plunder')).toBe(true);else await beginCastFromHand(g,1,card.id);}};
}
it.each(['hand','plunder'] as const)('Heat Ray from %s resolves the Orb copy first, using independent directions and origins without a second fee or physical spell',async zone=>{
 const {g,card,cast}=setup('Heat Ray',zone),north=token(g,'North of Orb',3,2,2),west=token(g,'West of caster',1,3,2);
 let picks=0;const mana=availableMana(g,1);
 await withModalQueueForTest(q=>{if(q.kind==='confirm'&&q.title==='Confirm Spell Cast'){q.resolve(true);return;}if(q.kind!=='single'||q.title!=='Heat Ray')throw Error(q.title);expect(availableMana(g,1)).toBe(mana-card.cost);
   if(picks++===0){expect(north.damage).toBe(0);q.resolve('N');}else{expect(north.damage).toBe(2);expect(west.damage).toBe(0);q.resolve('W');}
 },cast);
 expect(picks).toBe(2);expect([north.damage,west.damage]).toEqual([2,2]);expect(availableMana(g,1)).toBe(mana-card.cost);
 expect([...g.cemetery[1],...g.cemetery[2]].filter(c=>c.id===card.id)).toHaveLength(1);
 expect(g.log.filter(l=>l.includes('copies Heat Ray.'))).toHaveLength(1);
});
it.each(['hand','plunder'] as const)('Holy Nova from %s: copy uses the Orb; original breaks a site Ward to choose underground only',async zone=>{
 const {g,cast}=setup('Holy Nova',zone),site=g.board[0][4].site!;grantWard(site,1,g);
 const underground=token(g,'Below',4,0,2,{region:'underground'}),above=token(g,'Above',4,0,2),atOrb=token(g,'Beside Orb',4,3,2);
 let picks=0;await withModalQueueForTest(q=>{if(q.kind==='confirm'&&q.title==='Confirm Spell Cast'){q.resolve(true);return;}if(q.kind!=='single'||q.title!=='Holy Nova')throw Error(q.title);
   expect(q.options.some(o=>o.label.includes('surface'))).toBe(true);
   if(picks++===0)q.resolve(null);
   else{expect(atOrb.damage).toBe(2);expect(underground.damage).toBe(0);q.resolve(q.options.find(o=>o.label.includes('underground'))!.value);}
 },cast);
 expect(picks).toBe(2);expect([underground.damage,above.damage,atOrb.damage]).toEqual([3,0,2]);expect(wardCount(site)).toBe(0);
 expect(g.log.filter(l=>l.includes('copies Holy Nova.'))).toHaveLength(1);expect(g.log.filter(l=>l.includes('Holy Nova erupts'))).toHaveLength(2);
});
it.each(['Holy Nova','Heat Ray'])('%s is not natively castable from either cemetery without permission',async name=>{
 const g=board(),c=magic(name);g.cemetery[1]=[c];expect(await beginCastFromCemetery(g,1,c.id)).toBe(false);expect(g.cemetery[1]).toEqual([c]);
});
it.each(['Holy Nova','Heat Ray'])('%s: a responding Sturmgeist destroys the real caster before any resolution-only choice',async name=>{
 const g=board(),mage=token(g,'Apprentice',2,1,1,{power:1,def:1,spellcaster:true});
 token(g,'Sturmgeist',3,2,2,{airborne:true,power:3});const c={...magic(name),_exclusiveToUnitId:mage.id};g.handSpells[1]=[c];grantWard(g.avatars[1],1,g);
 let choices=0;const old=availableMana(g,1);await withModalQueueForTest(q=>{if(q.kind==='confirm'&&q.title==='Confirm Spell Cast'){q.resolve(true);return;}if(q.kind!=='single')throw Error(q.title);
 if(q.title===name){choices++;q.resolve(q.options[0].value);return;}q.resolve(q.options.find(o=>o.label.includes('Apprentice'))?.value??q.options[0].value);
 },()=>beginCastFromHand(g,1,c.id));
 expect(choices).toBe(0);expect(g.log.some(l=>l.includes('resolves without effect'))).toBe(true);
 expect(g.cemetery[1].some(x=>x.id===c.id)).toBe(true);expect(availableMana(g,1)).toBe(old-c.cost);expect(wardCount(g.avatars[1])).toBe(1);
});
