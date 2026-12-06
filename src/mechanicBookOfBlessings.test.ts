import {describe,it,expect} from 'vitest';
import {beginCastFromHand,resolvePendingPlayOnCell,startGameForTest,withModalQueueForTest,type Artifact,type Card,type Game,type Token,type Unit} from './App';
import {runSpell} from './abilities/spells';

function realm(){
  const av=(id:string):Extract<Card,{kind:'Avatar'}>=>({id,name:'Sorcerer',kind:'Avatar',element:'Air',power:1,life:20,code:'SORCERER'});
  const g=startGameForTest({avatars:{1:{card:av('a')},2:{card:av('b')}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});
  g.turn=1;g.turnNumber=3;g.phase='Main';g.viewRegion='surface';g.firstTurnSiteLock={1:false,2:false};
  for(const [y,row] of g.board.entries())for(const [x,cell] of row.entries())cell.site={id:`${x},${y}`,type:'Site',name:'Valley',controller:1,elements:[],isWater:false};
  return g;
}
function ally(g:Game,name:string,x=2,y=2,p:1|2=1):Token{
  const u:Token={id:name,name,kind:'Token',element:'Air',player:p,x,y,region:'surface',power:5,tapped:false,carrying:[]};
  g.board[y][x].units.push(u);return u;
}
function equip(g:Game,c:Unit){
  const book:Artifact={id:'book',name:'Book of Blessings',kind:'Artifact',player:c.player,owner:c.player,carriedBy:c.id,x:c.x,y:c.y,region:c.region};
  c.carrying.push(book.id);g.artifacts.push(book);return book;
}
function magic(name:string):Extract<Card,{kind:'Spell'}>{return {id:'spell-'+name,name,kind:'Spell',element:'Air',cost:0,threshold:{}};}
describe('Book of Blessings listens to actual choices once for each casting',()=>{
  it('declared Zap wards the chosen ally before damage, and recasting the very same physical card works again',async()=>{
    const g=realm(),chosen=ally(g,'Chosen'),other=ally(g,'Other');equip(g,g.avatars[1]);const spell=magic('Zap!');
    for(let n=0;n<2;n++){
      g.cemetery[1]=g.cemetery[1].filter(c=>c.id!==spell.id);g.handSpells[1]=[spell];
      await withModalQueueForTest(req=>{
        if(req.kind==='confirm')req.resolve(true);
        else if(req.kind==='single')req.resolve((req.options.find(o=>o.label.includes('Chosen'))??req.options[0]).value);
      },async()=>{await beginCastFromHand(g,1,spell.id);await resolvePendingPlayOnCell(g,chosen.x,chosen.y);});
      expect(chosen.damage??0).toBe(0);expect((other as any)._ward).toBeFalsy();
      expect(g.log.filter(msg=>msg==='Book of Blessings wards Chosen.')).toHaveLength(n+1);
    }
  });
  it('chooses the real ally on a stacked tile for non-targeted Overpower; an unrelated caster cannot use the book',async()=>{
    const g=realm(),a=ally(g,'First'),b=ally(g,'Second'),mage=ally(g,'Caster',1,2);mage.spellcaster=true;equip(g,mage);
    const spell=magic('Overpower');
    const run=(caster:Unit)=>withModalQueueForTest(r=>{if(r.kind==='single')r.resolve(r.options.find(o=>o.label.includes('Second'))!.value);},
      async()=>runSpell(g,1,spell,{kind:'click',x:b.x,y:b.y,casterId:caster.id}));
    await run(mage);
    expect([(a as any)._ward,(b as any)._ward,(b as any)._tempPowerBonus]).toEqual([undefined,1,2]);
    delete (b as any)._ward;(g as any)._lastCasterId=mage.id;
    await run(g.avatars[1]);expect((b as any)._ward).toBeFalsy();
  });
  it('does not trigger on a cancelled selection or an enemy, and never wards the unit an area spell happens to hit',async()=>{
    const g=realm(),a=ally(g,'One'),b=ally(g,'Two'),enemy=ally(g,'Enemy',1,2,2);equip(g,g.avatars[1]);
    await withModalQueueForTest(r=>{if(r.kind==='single')r.resolve(null);},async()=>{
      expect(await runSpell(g,1,magic('Overpower'),{kind:'click',x:a.x,y:a.y})).toBe(false);
    });
    await runSpell(g,1,magic('Shrink'),{kind:'click',x:enemy.x,y:enemy.y,casterId:g.avatars[1].id});
    await runSpell(g,1,magic('Minor Explosion'),{kind:'click',x:a.x,y:a.y,casterId:g.avatars[1].id});
    expect([a,b,enemy].every(u=>!(u as any)._ward)).toBe(true);
    expect(g.log.some(l=>l.includes('Book of Blessings wards'))).toBe(false);
  });
  it.each([1,2])('Chain Lightning locks %i declared identities; only one choice can trigger the Book',async n=>{
    const g=realm(),a=ally(g,'First arc'),b=ally(g,'Second arc',3,2);equip(g,g.avatars[1]);
    const declared=[a,b].slice(0,n).map(u=>u.id);
    await runSpell(g,1,magic('Chain Lightning'),{kind:'click',x:a.x,y:a.y,casterId:g.avatars[1].id,declaredUnitTargets:declared});
    expect(a.damage??0).toBe(n===1?0:2);expect(b.damage??0).toBe(n===1?0:2);
    expect(g.log.filter(l=>l.startsWith('Book of Blessings wards'))).toHaveLength(n===1?1:0);
  });
  it.each([1,2])('Recall choosing %i allies reports its complete selection, not one ward per UI pick',async n=>{
    const g=realm(),a=ally(g,'One'),b=ally(g,'Two',3,2);equip(g,g.avatars[1]);
    await withModalQueueForTest(r=>{if(r.kind==='multi')r.resolve(r.options.filter(o=>o.label.includes('One')||(n===2&&o.label.includes('Two'))).map(o=>o.value));},
      async()=>{await runSpell(g,1,magic('Recall'),{kind:'immediate',casterId:g.avatars[1].id});});
    expect(!!(a as any)._ward).toBe(n===1);expect(!!(b as any)._ward).toBe(false);
  });
});
