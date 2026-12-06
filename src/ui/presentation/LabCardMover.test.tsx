import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe,expect,it } from 'vitest';
import { blankRulesLabStart,labTransfer,startGameForTest,type Card,type Game } from '../../App';
import { BattlefieldPlaymatFrame } from './BattlefieldPlaymatFrame';
import { LabCardMover,labRealmMenuEntries,type LabCardIntent } from './LabCardMover';

const site:Card={id:'s',name:'Valley',kind:'Site',elements:['Earth']};
const magic:Card={id:'m',name:'Lightning Bolt',kind:'Spell',element:'Air',cost:2,threshold:{Air:1},spellCode:'LIGHTNING_BOLT'};
const minion:Card={id:'u',name:'Ogre Goons',kind:'Unit',element:'Fire',cost:3,power:3,threshold:{Fire:1},spellcaster:undefined};
const setup=()=>startGameForTest(blankRulesLabStart().setup);
const render=(g:Game,intent:LabCardIntent,picking=false)=>renderToStaticMarkup(<LabCardMover
  game={g} intent={intent} catalog={[site,magic,minion]} defaultPlayer={1} picking={picking} boardPick={null}
  onPick={()=>{}} onResume={()=>{}} onClose={()=>{}} onCommit={()=>null}/>);

describe('Rules Lab card mover',()=>{
  it('uses combat-style action rows in the card chooser without positioning the form as a tile popup',()=>{
    const html=render(setup(),{kind:'browse'});
    const dialog=html.match(/<dialog\b[^>]*>/)?.[0]??'';
    expect(dialog).toContain('so-board-action-form');expect(dialog).toContain('so-board-tile-actions');
    expect(dialog).not.toContain('so-board-action-stack');
    const buttons=html.match(/<button\b[^>]*>/g)??[];
    expect(buttons.length).toBeGreaterThan(1);
    expect(buttons.every(b=>b.includes('so-target-magnet-intent'))).toBe(true);
  });
  it('starts a tile search with placeable card types rather than uncastable Magic or a second site',()=>{
    const intent={kind:'catalog' as const,x:0,y:0};
    const g=setup();
    expect(render(g,intent)).toContain('Valley');expect(render(g,intent)).not.toContain('Lightning Bolt');
    const result=labTransfer(g,{zone:'catalog',card:site},{zone:'realm',pid:1,x:0,y:0,region:'surface'});
    if(!result.ok)throw Error(result.error);
    const html=render(result.game,intent);
    expect(html).toContain('Add to tile 1');expect(html).toContain('Ogre Goons');expect(html).not.toContain('Valley');
  });
  it('opens a specific physical card from the other hand and omits invalid destinations',()=>{
    const g=setup();g.handSpells[2].push(magic);
    const html=render(g,{kind:'move',source:{zone:'hand',pid:2,id:magic.id}});
    expect(html).toContain('Move Lightning Bolt');expect(html).toContain('From P2 · Hand');
    expect(html).toMatch(/value="2\|cemetery" selected=""/);expect(html).toContain('P1 · Spellbook');
    expect(html).not.toContain('Realm · a tile');expect(html).not.toContain('P1 · Atlas');
    expect(html).not.toContain('P2 · Hand</option>');
  });
  it('keeps the original seat selected when an opposing minion is picked from the board',()=>{
    let g=setup();
    for(const card of [site,minion]){
      const r=labTransfer(g,{zone:'catalog',card},{zone:'realm',pid:2,x:0,y:0,region:'surface'});
      if(!r.ok)throw Error(r.error);g=r.game;
    }
    const entry=labRealmMenuEntries(g).find(r=>r.name===minion.name)!;
    expect(entry.detail).toBe('Tile 1 · surface · P2');
    const html=render(g,{kind:'move',source:entry.source});
    expect(html).toMatch(/value="2" selected="">P2 · Sorcerer/);
    expect(html).toContain('Choose tile on the board');expect(html).toContain('Choose a tile to place this piece.');
    expect(render(g,{kind:'move',source:entry.source},true)).toContain('Tap a destination tile');
  });
  it('provides an add action on an empty deck without offering to draw',()=>{
    const html=render(setup(),{kind:'pile',pid:2,zone:'atlas'});
    expect(html).toContain('Add a card to this Atlas');expect(html).toContain('No cards available here');
    expect(html).not.toContain('Move card</button>');
  });
  it('offers to equip a portable artifact when a bearer shares the destination tile',()=>{
    const g=setup(),avatar=g.avatars[2];
    const r=labTransfer(g,{zone:'catalog',card:site},{zone:'realm',pid:2,x:avatar.x,y:avatar.y,region:'surface'});
    if(!r.ok)throw Error(r.error);
    r.game.handSpells[1].push({kind:'ArtifactCard',id:'gear',name:'Blade of Thorns',cost:1});
    const intent:LabCardIntent={kind:'move',source:{zone:'hand',pid:1,id:'gear'},tile:{x:avatar.x,y:avatar.y}};
    const html=render(r.game,intent);
    expect(html).toContain('Carried by P2 · Sorcerer');expect(html).toContain('On the ground');
    expect(render(r.game,{...intent,tile:{x:0,y:0}})).not.toContain('Place artifact');
  });
  it('enables both players’ piles for setup, without enabling inactive decks in a match',()=>{
    const frame=(editing:boolean)=>{
      const counts={atlasCount:2,spellbookCount:3,cemeteryCount:0,banishedCount:0,...(editing?{onSetupPile:()=>{}}:{})};
      return renderToStaticMarkup(<BattlefieldPlaymatFrame playerOne={{...counts,player:1}}
        playerTwo={{...counts,player:2}}><div/></BattlefieldPlaymatFrame>);
    };
    const setupButtons=frame(true).match(/<button\b[^>]*>/g)??[];
    expect(setupButtons.filter(b=>b.includes('in setup'))).toHaveLength(8);
    expect(setupButtons.filter(b=>b.includes('in setup')).every(b=>!b.includes('disabled')&&b.includes('data-draw-ready="false"'))).toBe(true);
    expect(frame(false)).toMatch(/disabled="" aria-label="Player 2 Atlas/);
  });
});
