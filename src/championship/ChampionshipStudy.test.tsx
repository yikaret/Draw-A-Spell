import React from 'react';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ChampionshipStudy } from './ChampionshipStudy';
import { CHAMPIONSHIP_MATCHUPS } from './catalog';
import { studyTestMatchup, studyTestPool } from './testFixtures';

const render = (cardPool = studyTestPool) => renderToStaticMarkup(<ChampionshipStudy cardPool={cardPool} matchups={[studyTestMatchup]} onLaunch={() => {}} onClose={() => {}} />);

describe('Championship Study launcher', () => {
  it('is explicit that AI generates new play and only opening order is seeded', () => {
    const markup = render();
    expect(markup).toContain('not a recording or reconstruction');
    expect(markup).toContain('The seed fixes the opening deck order only');
    expect(markup).toContain('not a verified historical replay');
    expect(markup).toContain('Play a finalist deck'); expect(markup).toContain('Watch AI vs AI');
    expect(markup).toContain('not the human finalists’ recorded strategies');
  });

  it('shows preserved deck counts, source links, and the human seat choice without a launch wizard', () => {
    const markup = render();
    expect(markup).toContain('Test Player A'); expect(markup).toContain('Test Player B');
    expect(markup).toContain('4 Atlas · 4 Spellbook · 1 Collection');
    expect(markup).toContain('Your deck · P1');
    expect(markup).toContain('rel="noopener noreferrer"');
    expect(markup).toContain('Sources and study notes');
    expect(markup).toContain('aria-label="Close championship study"');
    expect(markup).toContain('type="submit" aria-describedby=');
    expect(markup).not.toContain('This matchup is not ready to launch');
  });

  it('disables launch and explains exact missing cards rather than creating proxy decks', () => {
    const markup = render([]);
    expect(markup).toContain('This matchup is not ready to launch');
    expect(markup).toContain('Valley');
    expect(markup).toMatch(/type="submit" disabled=""/);
    expect(markup).toContain('No cards will be substituted or silently omitted');
  });

  it('handles an empty evidence catalog honestly', () => {
    const markup = renderToStaticMarkup(<ChampionshipStudy cardPool={studyTestPool} matchups={[]} onLaunch={() => {}} />);
    expect(markup).toContain('No verified championship decklists are available yet');
    expect(markup).not.toContain('Start study match');
  });

  it('uses phone-friendly stacked cards, numeric seed entry, and touch-size controls', () => {
    const css = readFileSync(new URL('./ChampionshipStudy.module.css', import.meta.url), 'utf8');
    expect(css).toContain('min-height: 44px'); expect(css).toContain('font-size: 16px');
    expect(css).toContain('@media (max-width: 560px)'); expect(css).toContain('grid-template-columns: minmax(0, 1fr)');
    expect(css).toContain('color: #182016');
    expect(render()).toContain('inputMode="numeric"');
  });

  it('offers collapsed caption-derived questions linked to all six verified commentary moments', () => {
    const final = CHAMPIONSHIP_MATCHUPS[0];
    const markup = renderToStaticMarkup(<ChampionshipStudy cardPool={studyTestPool}
      matchups={[{ ...studyTestMatchup, studyMoments: final.studyMoments }]} onLaunch={() => {}} />);
    expect(markup).toContain('Commentary study moments');
    expect(markup).toContain('Prompts derived from automatic captions; not reconstructed board states.');
    expect(markup).toMatch(/<details[^>]*><summary>Commentary study moments<\/summary>/);
    expect(markup).not.toMatch(/<details[^>]*\bopen(?:=|\s|>)/);
    for (const moment of final.studyMoments!) {
      expect(markup).toContain(`&amp;t=${moment.source.timestampSeconds}`);
      expect(markup).toContain(moment.question);
      expect(markup).toContain(moment.source.label);
    }
  });

  it('omits the commentary section when no reviewed moments are available', () => {
    expect(render()).not.toContain('Commentary study moments');
  });
});
