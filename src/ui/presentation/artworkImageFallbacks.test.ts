import { describe, expect, it } from 'vitest';
import { advanceImageSource, decorativeImageError, orderedImageSources } from './artworkImageFallbacks';

describe('known artwork fallback queues', () => {
  it('keeps original sources ahead of guesses without duplicates or empty requests', () => {
    expect(orderedImageSources(' /assets/optimized/card-hash.webp ', [
      '/assets/optimized/card-hash.webp', '', ' /assets/Images/card.png ', '/assets/Images/card.png',
      '/assets/optimized/card-hash.png',
    ])).toEqual(['/assets/optimized/card-hash.webp', '/assets/Images/card.png', '/assets/optimized/card-hash.png']);
    expect(orderedImageSources(undefined, [' /assets/Images/fallback.jpg '])).toEqual(['/assets/Images/fallback.jpg']);
    expect(orderedImageSources(null)).toEqual([]);
  });

  it('advances to the actual original and exhausts its queue without requesting undefined or retrying forever', () => {
    const image = {
      src: '/assets/optimized/card-hash.webp', dataset: { fallbacks: '/assets/Images/card.png|/last.jpg' },
    } as Pick<HTMLImageElement, 'src' | 'dataset'>;
    expect(advanceImageSource(image)).toBe(true);
    expect(image.src).toBe('/assets/Images/card.png');
    expect(advanceImageSource(image)).toBe(true);
    expect(image.src).toBe('/last.jpg');
    expect(advanceImageSource(image)).toBe(false);
    expect(advanceImageSource(image)).toBe(false);
    expect(image.src).toBe('/last.jpg');
    expect(image.dataset.fallbacks).toBe('');
  });

  it('hides decorative artwork only after its real original fallback also fails', () => {
    const image = {
      src: '/assets/optimized/card-hash.webp', dataset: { fallbacks: '/assets/Images/card.png' },
      style: { visibility: '' },
    } as unknown as HTMLImageElement;
    decorativeImageError({ currentTarget: image });
    expect(image.src).toBe('/assets/Images/card.png');
    expect(image.style.visibility).toBe('');
    decorativeImageError({ currentTarget: image });
    expect(image.style.visibility).toBe('hidden');
  });
});
