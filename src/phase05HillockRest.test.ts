import {it,expect} from 'vitest';
import {startGameForTest,handleUnitSummoned,settleTriggeredWork,withModalQueueForTest,resolveMoveAndAttack,
  isMinionDisabledHere,disableUnitUntilNextTurn,moveUnitTo,type Game,type Token,type Card} from './App';
function world(){
 const a:Extract<Card,{kind:'Avatar'}>={id:'a',name:'Sorcerer',kind:'Avatar',code:'SORCERER',element:'Air',power:1,life:20};
 const g=startGameForTest({avatars:{1:{card:a},2:{card:{...a,id:'b'}}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});
 Object.assign(g,{phase:'Main',turn:1,turnNumber:5,viewRegion:'surface',firstTurnSiteLock:{1:false,2:false}});
 g.board.forEach((r,y)=>r.forEach((c,x)=>{c.site={id:x+':'+y,name:'Steppe',type:'Site',controller:1,elements:['Earth'],isWater:false};}));return g;
}
type C=Extract<Card,{kind:'Unit'}>;let serial=0;
const card=(name:string,add:Partial<C>={}):C=>({kind:'Unit',id:'src'+ ++serial,name,threshold:{},element:'Earth',cost:1,power:3,spellcaster:false,...add});
function entry(g:Game,c:C,p:1|2,x:number,y:number,add:Partial<Token>={}){
 const u:Token={kind:'Token',id:'unit'+ ++serial,name:c.name,element:'Earth',player:p,x,y,region:'surface',power:c.power,def:12,
  damage:0,carrying:[],tapped:false,spellcaster:c.spellcaster,...add};(u as any)._srcCard=c;g.board[y][x].units.push(u);return u;
}
const summon=(g:Game,u:Token)=>handleUnitSummoned(g,u.player,u,(u as any)._srcCard);
it('an entering minion is not at rest during its real Genesis choice and becomes disabled as soon as the storyline empties',async()=>{
 const g=world(),b=entry(g,card('Hillock Basilisk'),1,1,2);await summon(g,b);
 const m=entry(g,card('Miracle Workers',{text:'Genesis → Return a minion that died this turn to hand.'}),2,1,1);
 const a=card('One'),d=card('Two');g.cemetery[2]=[a,d];g.unitsDiedThisTurn={1:[],2:[a,d]};
 let asked=0;await withModalQueueForTest(req=>{if(req.kind==='confirm'){expect(isMinionDisabledHere(g,m)).toBe(false);req.resolve(true);return;}if(req.kind!=='single')throw Error(req.title);
   expect(isMinionDisabledHere(g,m)).toBe(false);asked++;req.resolve(req.options[0].value);
 },()=>settleTriggeredWork(g,()=>summon(g,m)));
 expect(asked).toBe(1);expect(g.handSpells[2].some(c=>c.id===a.id)).toBe(true);
 expect(isMinionDisabledHere(g,m)).toBe(true);expect((g as any)._hillockStory).toBeUndefined();
});
it.each(['surface','underground','underwater','void'] as const)('the gaze respects controller-relative front, same-region here and self-exclusion in %s',region=>{
 const g=world(),b=entry(g,card('Hillock Basilisk'),1,2,1,{region});
 const at=(x:number,y:number,r=region)=>entry(g,card('Other'),2,x,y,{region:r});
 const here=at(2,1),north=at(2,0),south=at(2,2),side=at(1,1),other=entry(g,card('Other depth'),2,2,1,{region:region==='surface'?'underground':'surface'});
 expect([b,here,north,south,side,other,g.avatars[1]].map(u=>isMinionDisabledHere(g,u))).toEqual([false,true,true,false,false,false,false]);
 b.player=2;expect([north,south].map(u=>isMinionDisabledHere(g,u))).toEqual([false,true]);
 (g as any)._tempSilencedUnits={[b.id]:g.turnNumber};expect(isMinionDisabledHere(g,here)).toBe(false);
 delete (g as any)._tempSilencedUnits;disableUnitUntilNextTurn(g,b,1,'Freeze');expect(isMinionDisabledHere(g,here)).toBe(false);
});
it.each([1,2] as const)('two previously resting Basilisks made to face each other use the older effect first regardless of board scan order (older P%s)',async older=>{
 const g=world(),a=entry(g,card('Hillock Basilisk'),2,1,2),b=entry(g,card('Hillock Basilisk'),1,1,1);
 const first=older===1?a:b,second=older===1?b:a;await summon(g,first);await summon(g,second);
 a.player=1;b.player=2; // A change of control isn't movement: both were already at rest.
 expect(isMinionDisabledHere(g,first)).toBe(false);expect(isMinionDisabledHere(g,second)).toBe(true);
 (g as any)._tempSilencedUnits={[first.id]:g.turnNumber};expect(isMinionDisabledHere(g,second)).toBe(false);expect(isMinionDisabledHere(g,first)).toBe(true);
});
it.each(['Hillock Basilisk','Stone-gaze Gorgons'])('the later-entering %s wins the initial non-resting gaze and keeps priority until the other source moves',async newcomer=>{
 const g=world(),older=entry(g,card('Hillock Basilisk'),1,1,2);await summon(g,older);
 const newer=entry(g,card(newcomer),2,1,1);await summon(g,newer);
 expect(isMinionDisabledHere(g,older)).toBe(true);expect(isMinionDisabledHere(g,newer)).toBe(false);
 // Windblast and other forced movement can move a disabled piece. Re-entry
 // reverses the running gaze: now it is the older minion that is active.
 expect(moveUnitTo(g,older,0,2,'surface',{sourcePlayer:2})).toBe(true);
 expect(moveUnitTo(g,older,1,2,'surface',{sourcePlayer:2})).toBe(true);
 expect(isMinionDisabledHere(g,newer)).toBe(true);expect(isMinionDisabledHere(g,older)).toBe(false);
});
it('Gorgons use adjacent, not nearby, same-region locations and resting, not untapped, pieces; Silence turns the source off',async()=>{
 const g=world(),b=entry(g,card('Stone-gaze Gorgons'),1,2,2);await summon(g,b);
 const here=entry(g,card('Here'),2,2,2,{tapped:true}),side=entry(g,card('West'),2,1,2),diagonal=entry(g,card('NW'),2,1,1),below=entry(g,card('Below'),2,2,2,{region:'underground'});
 expect([b,here,side,diagonal,below].map(u=>isMinionDisabledHere(g,u))).toEqual([false,true,true,false,false]);
 (g as any)._tempSilencedUnits={[b.id]:g.turnNumber};expect(isMinionDisabledHere(g,here)).toBe(false);
});
it('a non-reciprocal chain resolves its source suppression before the next gaze',()=>{
 const g=world(),a=entry(g,card('Hillock Basilisk'),1,1,3),b=entry(g,card('Hillock Basilisk'),1,1,2),victim=entry(g,card('Resting'),2,1,1);
 expect(isMinionDisabledHere(g,b)).toBe(true);expect(isMinionDisabledHere(g,victim)).toBe(false);
 (g as any)._tempSilencedUnits={[a.id]:g.turnNumber};expect(isMinionDisabledHere(g,b)).toBe(false);expect(isMinionDisabledHere(g,victim)).toBe(true);
});
it('a forced mover is active through later events of the same storyline; an unmoved bystander is immediately disabled',async()=>{
 const g=world(),b=entry(g,card('Hillock Basilisk'),1,1,2),m=entry(g,card('Moving'),2,0,1),stander=entry(g,card('Stays'),2,1,1);
 await settleTriggeredWork(g,async()=>{
   expect(moveUnitTo(g,m,1,1,'surface',{sourcePlayer:1})).toBe(true);await Promise.resolve();
   expect(isMinionDisabledHere(g,m)).toBe(false);expect(isMinionDisabledHere(g,stander)).toBe(true);
 });
 expect(isMinionDisabledHere(g,m)).toBe(true);
});
it('a Basilisk moving into combat disables stationary units before Defend; a defender coming from the side still counterstrikes',async()=>{
 const g=world(),b=entry(g,card('Hillock Basilisk'),1,2,3);
 const t=entry(g,card('Original'),2,2,2),standing=entry(g,card('Standing'),2,2,2),reinforce=entry(g,card('Rescuer'),2,1,2);
 let offered=false;
 await withModalQueueForTest(req=>{
  if(req.kind==='multi'&&req.title==='Defend'){
    expect(isMinionDisabledHere(g,standing)).toBe(true);expect(req.options.some(o=>o.label.startsWith('Standing'))).toBe(false);
    const choice=req.options.find(o=>o.label.startsWith('Rescuer'));expect(choice).toBeTruthy();offered=true;req.resolve([choice!.value]);
  }else if(req.kind==='confirm')req.resolve(req.title!=='Defender Option');
  else if(req.kind==='single')req.resolve(req.options[req.options.length-1]?.value??null);else throw Error(req.title);
 },()=>resolveMoveAndAttack(g,1,b.id,{x:2,y:2,region:'surface'},{preferredTargetUnitId:t.id}));
 expect(offered,g.log.join(';')).toBe(true);expect([reinforce.x,reinforce.y,reinforce.damage]).toEqual([2,2,3]);expect(b.damage).toBe(3);
 expect(isMinionDisabledHere(g,reinforce)).toBe(true);
});
