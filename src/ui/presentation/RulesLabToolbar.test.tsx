import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { RulesLabToolbar } from './RulesLabToolbar';
import { blankRulesLabStart, judgeScenarioSettled, startGameForTest } from '../../App';

const noop = () => {};
const toolbar = (running=false,ready=true,canRun=true) => renderToStaticMarkup(
  <RulesLabToolbar {...{running,ready,canRun}} onCards={noop} onMode={noop} onTools={noop} />,
);

describe('board-first Rules Lab', () => {
  it('opens an editable empty local table even before the catalog is ready', () => {
    const launch = blankRulesLabStart();
    expect(launch.mode).toBe('test');
    expect(launch.playerTypes).toEqual({1:'human',2:'human'});
    const g = startGameForTest(launch.setup);
    expect(g.board.flat()).toHaveLength(20);
    expect(g.board.flat().filter(tile=>tile.site)).toHaveLength(0);
    expect(g.board.flat().flatMap(tile=>tile.units).map(unit=>unit.name)).toEqual(['Sorcerer','Sorcerer']);
    expect(g).toMatchObject({_gmMode:{source:'test',enabled:true,rulesActive:false},phase:'Main',
      handAtlas:{1:[],2:[]},handSpells:{1:[],2:[]},mulliganAllowed:{1:false,2:false}});
    expect(judgeScenarioSettled(g)).toBe(true);
  });
  it('uses separate instances of the catalog Sorcerer without borrowing a player deck', () => {
    const base = {...blankRulesLabStart().setup.avatars[1].card,image:'sorcerer.webp'};
    const {setup} = blankRulesLabStart([base]);
    expect(setup.avatars[1].card.image).toBe(base.image);
    expect(new Set([base.id,setup.avatars[1].card.id,setup.avatars[2].card.id]).size).toBe(3);
    expect(setup.decks).toEqual({1:{atlas:[],spellbook:[]},2:{atlas:[],spellbook:[]}});
  });
  it('offers three controls in setup, and only pause and tools while rules are on', () => {
    const paused = toolbar();
    expect(paused.match(/<button /g)).toHaveLength(3);
    expect(paused).toContain('Run with rules');
    expect(paused).toContain('Tap a tile to edit');
    expect(paused).toContain('Cards &amp; zones');
    const active = toolbar(true);
    expect(active).toContain('Pause to edit');
    expect(active).toContain('Lab tools');
    expect(active).not.toContain('Cards &amp; zones');
  });
  it('does not enter editing mid-resolution; tools remain available for reading', () => {
    expect(toolbar(false,false).match(/disabled=""/g)).toHaveLength(2);
    expect(toolbar(true,false).match(/disabled=""/g)).toHaveLength(1);
    expect(toolbar(false,true,false).match(/disabled=""/g)).toHaveLength(1);
  });
  it('keeps the landscape fullscreen control directly accessible during setup, live rules, and pending decisions',()=>{
    for(const running of [false,true]){
      const html=renderToStaticMarkup(<RulesLabToolbar running={running} ready={false} canRun
        onCards={noop} onTools={noop} onMode={noop} displayControl={<button type="button">Exit fullscreen</button>}/>);
      expect(html.match(/<button type="button">Exit fullscreen<\/button>/g)).toHaveLength(1);
    }
  });
});
