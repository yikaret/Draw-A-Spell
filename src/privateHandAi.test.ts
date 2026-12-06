import {describe, expect, it} from 'vitest';
import {
  availableMana, beginCastFromAlgorHand, beginCastFromMorganaHand, cpuTryPrivateHandTactics,
  gainMana, privateHandCasterForCard, resolvePendingPlayOnCell, spendMana, startGameForTest,
  withCpuResolutionContext, withLiveGameProviderForTest,
  type Artifact, type Card, type Game, type Token,
} from './App';
import {registerSpell} from './abilities/spells';

type Spell=Extract<Card,{kind:'Spell'}>;
function setup(): Game {
  const avatar=(id:string):Extract<Card,{kind:'Avatar'}>=>({id,kind:'Avatar',name:'Sorcerer',element:'Earth',power:1,life:20,code:'SORCERER'});
  const game=startGameForTest({avatars:{1:{card:avatar('a1')},2:{card:avatar('a2')}},decks:{1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}}});
  game.turn=1;game.turnNumber=3;game.phase='Main';
  (game as any)._cpuPlayerIds=[1,2];
  for(let y=0;y<game.height;y++)for(let x=0;x<game.width;x++)game.board[y][x].site={id:`s${x}${y}`,type:'Site',name:'Plain',controller:1,elements:['Earth'],isWater:false};
  game.board[1][1].site!.elements=['Water'];game.board[1][1].site!.isWater=true;
  game.avatars[1].life=15;game.board[game.avatars[1].y][game.avatars[1].x].site!.isWater=true;
  gainMana(game,1,20);
  return game;
}
function caster(game:Game,name='Runeling',hand:Card[]=[]):Token {
  const token:Token={id:'private-caster',kind:'Token',name,player:1,element:'Air',x:1,y:1,region:'surface',tapped:false,power:5,damage:0,carrying:[],spellcaster:true};
  (token as any)._srcCard={id:'caster-card',kind:'Unit',name,element:'Air',power:5,cost:2,threshold:{Air:1},spellcaster:true,text:'Spellcaster'};
  (token as any)._morganaHand=hand;game.board[1][1].units.push(token);return token;
}
function omphalos(game:Game,name='Algor Omphalos',hand:Card[]=[]):Artifact {
  const artifact:Artifact={id:'private-omphalos',kind:'Artifact',name,player:1,owner:1,x:1,y:1,region:'surface',carriedBy:null};
  (artifact as any)._algorHand=hand;game.artifacts.push(artifact);game.board[1][1].artifacts.push(artifact);return artifact;
}
const font=():Spell=>({id:'private-font',kind:'Spell',name:'Font of Life',spellCode:'FONT_OF_LIFE',element:'Water',cost:1,threshold:{Water:1},text:'Heal your units in water.'});
const soldier=():Extract<Card,{kind:'Unit'}>=>({id:'private-soldier',kind:'Unit',name:'Foot Soldier',element:'Earth',cost:1,threshold:{Earth:1},power:1,spellcaster:undefined});
const blade=():Extract<Card,{kind:'ArtifactCard'}>=>({id:'private-blade',kind:'ArtifactCard',name:'Sword and Shield',element:'Earth',cost:1});

describe('CPU private spell hands',()=>{
  it.each(['magic','artifact'])('keeps private %s effects, costs and cards in the CPU working clone when a live provider is installed',async(kind)=>{
    const base=setup();omphalos(base,'Algor Omphalos',[kind==='magic'?font():blade()]);
    const working=structuredClone(base);const before=JSON.stringify(base);const mana=availableMana(working,1);
    let syncs=0;
    await withLiveGameProviderForTest(base,async()=>{
      expect(await withCpuResolutionContext(working,()=>cpuTryPrivateHandTactics(working,1))).toBe(true);
      expect(JSON.stringify(base)).toBe(before);expect(availableMana(working,1)).toBe(mana-1);
      expect((working.artifacts.find(artifact=>artifact.id==='private-omphalos') as any)._algorHand).toHaveLength(0);
      if(kind==='magic')expect(working.avatars[1].life).toBeGreaterThan(base.avatars[1].life);
      else expect(working.artifacts.some(artifact=>artifact.name==='Sword and Shield')).toBe(true);
      expect(syncs).toBe(0);
      // A normal UI sync is restored as soon as the bounded action finishes.
      const empty=caster(working,'Runeling',[]);await beginCastFromMorganaHand(working,1,empty,'missing');
      expect(syncs).toBe(1);
    },()=>syncs++);
  });

  it('restores the live state provider and normal sync after an interrupted CPU action',async()=>{
    const base=setup();const working=structuredClone(base);const token=caster(working,'Runeling',[font()]);let syncs=0;
    await withLiveGameProviderForTest(base,async()=>{
      await expect(withCpuResolutionContext(working,async()=>{throw new Error('interrupted');})).rejects.toThrow('interrupted');
      // The live game has no such caster: restoration prevents a stale clone
      // from resolving a private cast once its CPU transaction is over.
      const mana=availableMana(working,1);await beginCastFromMorganaHand(working,1,token,'private-font');
      expect((token as any)._morganaHand).toHaveLength(1);expect(availableMana(working,1)).toBe(mana);
      (token as any)._morganaHand=[];await beginCastFromMorganaHand(working,1,token,'missing');expect(syncs).toBe(1);
    },()=>syncs++);
  });

  it('does not let an abandoned old-match prompt suppress a new game or overwrite its newer context',async()=>{
    const base=setup();const working=structuredClone(base);const replacement=setup();
    const next=structuredClone(replacement);const empty=caster(replacement,'Runeling',[]);const nextEmpty=caster(next,'Runeling',[]);
    let release!:()=>void;let syncs=0;
    await withLiveGameProviderForTest(base,async()=>{
      const abandoned=withCpuResolutionContext(working,()=>new Promise<void>(resolve=>{release=resolve;}));
      await withLiveGameProviderForTest(replacement,async()=>{
        await beginCastFromMorganaHand(replacement,1,empty,'missing');expect(syncs).toBe(1);
        await withCpuResolutionContext(next,async()=>{
          release();await abandoned;
          await beginCastFromMorganaHand(next,1,nextEmpty,'missing');expect(syncs).toBe(1);
        });
        await beginCastFromMorganaHand(replacement,1,empty,'missing');expect(syncs).toBe(2);
      },()=>syncs++);
    });
  });

  it.each(['Algor Omphalos','Dank Omphalos'])('casts a real immediate spell from %s with real payment and source removal',async(name)=>{
    const game=setup();const card=font();const artifact=omphalos(game,name,[card]);
    const avatar=game.avatars[1];avatar.life=15;game.board[avatar.y][avatar.x].site!.isWater=true;
    const mana=availableMana(game,1);const mainHand=game.handSpells[1].length;
    expect(await cpuTryPrivateHandTactics(game,1)).toBe(true);
    expect(avatar.life).toBeGreaterThan(15);expect(availableMana(game,1)).toBe(mana-1);
    expect((artifact as any)._algorHand).toHaveLength(0);expect(game.handSpells[1]).toHaveLength(mainHand);
    expect(game.cemetery[1].filter(card=>card.id==='private-font')).toHaveLength(1);
    expect((game as any)._lastCasterId).toBe(`ALG_${artifact.id}`);
  });

  it.each(['Morgana le Fay','Runeling'])('casts a private minion from %s without borrowing the main hand',async(name)=>{
    const game=setup();const token=caster(game,name,[soldier()]);const mana=availableMana(game,1);
    expect(await cpuTryPrivateHandTactics(game,1)).toBe(true);
    expect((token as any)._morganaHand).toHaveLength(0);
    expect(game.board.flat().flatMap(cell=>cell.units).some(unit=>unit.name==='Foot Soldier')).toBe(true);
    expect(availableMana(game,1)).toBe(mana-1);expect(game.handSpells[1]).toHaveLength(0);
    expect(game.cemetery[1].filter(card=>card.id==='private-soldier')).toHaveLength(0);
  });

  it('does not waste a private Font of Life when no ally in water is wounded',async()=>{
    const game=setup();game.avatars[1].life=20;const artifact=omphalos(game,'Algor Omphalos',[font()]);const mana=availableMana(game,1);
    expect(await cpuTryPrivateHandTactics(game,1)).toBe(false);expect((artifact as any)._algorHand).toHaveLength(1);expect(availableMana(game,1)).toBe(mana);
  });

  it('summons an Omphalos minion to the actual artifact site without also putting the same card into its cemetery',async()=>{
    const game=setup();const artifact=omphalos(game,'Algor Omphalos',[soldier()]);
    expect(await cpuTryPrivateHandTactics(game,1)).toBe(true);
    const unit=game.board[artifact.y][artifact.x].units.find(unit=>unit.name==='Foot Soldier');
    expect(unit).toBeDefined();expect((artifact as any)._algorHand).toHaveLength(0);
    expect(game.cemetery[1].filter(card=>card.id==='private-soldier')).toHaveLength(0);
  });

  it.each(['unit','artifact'])('conjures a private matching-element artifact from a %s source',async(source)=>{
    const game=setup(), gear={...blade(),element:'Water' as const,elements:['Water']};
    const holder=source==='unit'?caster(game,'Runeling',[gear]):omphalos(game,'Dank Omphalos',[gear]);
    expect(await cpuTryPrivateHandTactics(game,1)).toBe(true);
    expect(game.artifacts.some(artifact=>artifact.name===gear.name)).toBe(true);
    expect((holder as any)[source==='unit'?'_morganaHand':'_algorHand']).toHaveLength(0);
  });
  it('does not let Dank Omphalos cast an off-element artifact from its private hand',async()=>{
    const game=setup(),gear=blade(),holder=omphalos(game,'Dank Omphalos',[gear]);
    expect(await cpuTryPrivateHandTactics(game,1)).toBe(false);expect((holder as any)._algorHand).toEqual([gear]);
  });

  it('casts a clicked private spell using its restricted caster and existing board-target path',async()=>{
    const game=setup();const card:Spell={...font(),id:'click',name:'Private Click Test',spellCode:'PRIVATE_CLICK_TEST',text:'Damage an enemy unit.'};
    registerSpell({code:'PRIVATE_CLICK_TEST',targeting:'click-unit',resolve(ctx,params){
      (ctx.state as any)._privateClick={params,caster:(ctx.state as any)._lastCasterId};return params.kind==='click';
    }});
    const token=caster(game,'Runeling',[card]);
    expect(await cpuTryPrivateHandTactics(game,1)).toBe(true);
    expect((game as any)._privateClick.caster).toBe(token.id);expect((game as any)._privateClick.params.kind).toBe('click');
    expect((token as any)._morganaHand).toHaveLength(0);expect((game as any)._pendingPlay).toBeUndefined();
  });

  it('keeps a cancelled or invalid private spell in its original hand and spends no mana',async()=>{
    const game=setup();const card:Spell={...font(),name:'Private Cancel Test',spellCode:'PRIVATE_CANCEL_TEST'};
    registerSpell({code:'PRIVATE_CANCEL_TEST',targeting:'click-unit',resolve(){return false;}});
    const token=caster(game,'Runeling',[card]);const mana=availableMana(game,1);
    expect(await cpuTryPrivateHandTactics(game,1)).toBe(false);
    expect((token as any)._morganaHand).toHaveLength(1);expect(availableMana(game,1)).toBe(mana);expect((game as any)._pendingPlay).toBeUndefined();
  });

  it.each(['mana','threshold','silence','wrong-element','enemy','missing-bearer'])('does not cast through an invalid Omphalos source: %s',async(reason)=>{
    const game=setup();const card=font();const artifact=omphalos(game,'Algor Omphalos',[card]);
    if(reason==='mana')spendMana(game,1,availableMana(game,1));
    if(reason==='threshold')card.threshold={Water:30};
    if(reason==='silence')game.auras.push({id:'rain',kind:'Aura',name:'Acid Rain',player:2,cost:0,threshold:{},element:'Air',shape:'2x2',anchor:{x:1,y:1},effect:{silenceSitesArtifacts:true}});
    if(reason==='wrong-element'){card.element='Fire';card.threshold={};}
    if(reason==='enemy'){artifact.player=2;artifact.owner=2;}
    if(reason==='missing-bearer')artifact.carriedBy='dead-unit';
    const mana=availableMana(game,1);
    expect(await cpuTryPrivateHandTactics(game,1)).toBe(false);
    expect((artifact as any)._algorHand).toHaveLength(1);expect(availableMana(game,1)).toBe(mana);
  });

  it('does not cast through an enemy, Silenced, disabled, or removed Runeling',async()=>{
    const game=setup();const card=font();const token=caster(game,'Runeling',[card]);
    token.player=2;expect(await cpuTryPrivateHandTactics(game,1)).toBe(false);token.player=1;
    (game as any)._tempSilencedUnits={[token.id]:10};expect(await cpuTryPrivateHandTactics(game,1)).toBe(false);delete (game as any)._tempSilencedUnits;
    (token as any)._timedUnitDisables=[{}];expect(await cpuTryPrivateHandTactics(game,1)).toBe(false);delete (token as any)._timedUnitDisables;
    game.board[token.y][token.x].units=game.board[token.y][token.x].units.filter(unit=>unit.id!==token.id);
    expect(await cpuTryPrivateHandTactics(game,1)).toBe(false);
    expect(privateHandCasterForCard(game,1,{source:'morgana',morganaId:token.id},card)).toBeNull();
  });

  it.each(['magic','minion','artifact'])('cannot borrow another caster\'s discount for a private %s',async(kind)=>{
    const game=setup();const card=kind==='magic'?font():kind==='minion'?soldier():blade();
    const token=caster(game,'Runeling',[card]);const avatar=game.avatars[1];
    const stone:Artifact={id:'other-stone',kind:'Artifact',name:"Philosopher's Stone",player:1,owner:1,x:avatar.x,y:avatar.y,region:'surface',carriedBy:avatar.id};
    game.artifacts.push(stone);avatar.carrying.push(stone.id);spendMana(game,1,availableMana(game,1));
    expect(await cpuTryPrivateHandTactics(game,1)).toBe(false);
    expect((token as any)._morganaHand).toHaveLength(1);expect(availableMana(game,1)).toBe(0);
  });

  it.each(['unit','artifact'])('cancels a stale pending cast when its %s source disappears',async(source)=>{
    const game=setup();const card:Spell={...font(),name:'Private Stale Test',spellCode:'PRIVATE_STALE_TEST'};
    registerSpell({code:'PRIVATE_STALE_TEST',targeting:'click-unit',resolve(){throw new Error('A stale source must not resolve.');}});
    if(source==='unit'){
      const token=caster(game,'Runeling',[card]);await beginCastFromMorganaHand(game,1,token,card.id);
      game.board[token.y][token.x].units=game.board[token.y][token.x].units.filter(unit=>unit.id!==token.id);
    }else{
      const artifact=omphalos(game,'Algor Omphalos',[card]);await beginCastFromAlgorHand(game,1,artifact,card.id);game.artifacts=[];
    }
    const mana=availableMana(game,1);await resolvePendingPlayOnCell(game,0,0);
    expect((game as any)._pendingPlay).toBeUndefined();expect(availableMana(game,1)).toBe(mana);
  });
});
