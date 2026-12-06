/** Keep known original artwork ahead of any guessed compatibility URLs. */
export function orderedImageSources(primary?: string | null, fallbacks: readonly string[] = []): string[] {
  return [...new Set([primary, ...fallbacks].map(source => source?.trim()).filter((source): source is string => !!source))];
}

/** Advance the finite queue shared by decorative images and card inspectors. */
export function advanceImageSource(image: Pick<HTMLImageElement, 'dataset' | 'src'>): boolean {
  const remaining = (image.dataset.fallbacks ?? '').split('|').filter(Boolean);
  const next = remaining.shift();
  image.dataset.fallbacks = remaining.join('|');
  if (!next) return false;
  image.src = next;
  return true;
}

export function decorativeImageError(event: { currentTarget: HTMLImageElement }): void {
  if (!advanceImageSource(event.currentTarget)) event.currentTarget.style.visibility = 'hidden';
}
