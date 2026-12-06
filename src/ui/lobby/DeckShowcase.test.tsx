import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { DeckShowcaseControl, DeckShowcasePicker, deckShowcaseOptions, sameShowcase } from './DeckShowcase';

const avatar = { name: 'Sorcerer', kind: 'Avatar', image: '/sorcerer.png' };
const bolt = { name: 'Lightning Bolt', kind: 'Spell', image: '/bolt.png', setName: 'Beta' };
const alt = { ...bolt, image: '/bolt-alpha.png', setName: 'Alpha' };
const site = { name: 'High Ground', kind: 'Site', image: '/high-ground.png' };
const noop = () => {};
const delivery = { artSources: (image?: string) => image ? [image, '/fallback.png'] : [], onArtError: noop };

it('deduplicates deck copies, but keeps distinct artwork and reserves the active Avatar for the default tile', () => {
  expect(deckShowcaseOptions([bolt, { ...bolt }, avatar, site, alt, { name: 'No art', kind: 'Unit' }], avatar))
    .toEqual([site, alt, bolt]);
  expect(sameShowcase(bolt, { ...bolt })).toBe(true);
  expect(sameShowcase(bolt, alt)).toBe(false);
});

it('shows current art and presents a named, clickable showcase control in the draft', () => {
  const markup = renderToStaticMarkup(<DeckShowcaseControl current={bolt} followsAvatar={false} enabled dialogId="test"
    open={false} onOpen={noop} {...delivery} />);
  expect(markup).toContain('aria-haspopup="dialog"');
  expect(markup).toContain('Deck showcase');
  expect(markup).toContain('Change artwork');
  expect(markup).toContain('Lightning Bolt');
  expect(markup).toContain('src="/bolt.png"');
  expect(markup).toContain('data-fallbacks="/fallback.png"');
});

it('offers the Avatar default, art previews, selection feedback, and a separate confirmation', () => {
  const markup = renderToStaticMarkup(<DeckShowcasePicker id="test" avatar={avatar} override={alt}
    options={[bolt, alt, site]} onClose={noop} onApply={noop} {...delivery} />);
  expect(markup).toContain('Find artwork');
  expect(markup).toContain('Use Avatar artwork');
  expect(markup).toContain('src="/bolt-alpha.png"');
  expect(markup).toContain('src="/high-ground.png"');
  expect(markup.match(/aria-pressed="true"/g)).toHaveLength(1);
  expect(markup).toContain('✓ Selected');
  expect(markup).toContain('Use this artwork');
  expect(markup).toContain('>Cancel</button>');
});

it('explains why an empty deck cannot pick artwork yet', () => {
  const markup = renderToStaticMarkup(<DeckShowcaseControl current={null} followsAvatar enabled={false} dialogId="test"
    open={false} onOpen={noop} {...delivery} />);
  expect(markup).toContain('disabled=""');
  expect(markup).toContain('Add a card with artwork');
});
