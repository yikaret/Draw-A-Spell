import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent } from 'react';
import { useReducedMotionPreference } from '../ui/motion';
import { decorativeImageError } from '../ui/presentation/artworkImageFallbacks';
import { AVATAR_QUEST_PROLOGUE } from './prologue';
import styles from './QuestFlyover.module.css';

export type QuestFlyoverTile = {
  x: number;
  y: number;
  name?: string;
  sources?: readonly string[];
};

type Props = {
  tiles: readonly QuestFlyoverTile[];
  width: number;
  height: number;
  start: { x: number; y: number };
  onFinish: () => void;
  reducedMotion?: boolean;
};

const TILE_WIDTH = 180;
const TILE_HEIGHT = 104;
const FLYOVER_MS = 9_200;
const FIRST_ART_WAIT_MS = 1_000;
const VILLAGE_ARRIVAL = 0.70;
type DialogueBeat = keyof typeof AVATAR_QUEST_PROLOGUE.flyover;

function flyoverKeyframes(
  viewportWidth: number,
  viewportHeight: number,
  columns: number,
  rows: number,
  startX: number,
  startY: number,
): Keyframe[] {
  const worldWidth = columns * TILE_WIDTH;
  const worldHeight = rows * TILE_HEIGHT;
  const closeZoom = Math.max(viewportWidth / (TILE_WIDTH * 1.25), viewportHeight / (TILE_HEIGHT * 1.25));
  const travelZoom = Math.max(viewportWidth / (TILE_WIDTH * 1.9), viewportHeight / (TILE_HEIGHT * 1.65));
  const finalZoom = Math.min(viewportWidth * 0.9 / worldWidth, viewportHeight * 0.72 / worldHeight);

  function follow(progress: number, zoom: number): string {
    const x = (columns - 0.5 + (startX - columns + 1) * progress) * TILE_WIDTH;
    const y = (0.5 + startY * progress) * TILE_HEIGHT;
    const left = Math.min(0, Math.max(viewportWidth - worldWidth * zoom, viewportWidth / 2 - x * zoom));
    const top = Math.min(0, Math.max(viewportHeight - worldHeight * zoom, viewportHeight / 2 - y * zoom));
    return `translate(${left}px, ${top}px) scale(${zoom})`;
  }

  const overview = `translate(${(viewportWidth - worldWidth * finalZoom) / 2}px, ${(viewportHeight - worldHeight * finalZoom) / 2}px) scale(${finalZoom})`;
  return [
    { offset: 0, transform: follow(0, closeZoom), easing: 'ease-in-out' },
    { offset: 0.09, transform: follow(0, closeZoom * 0.94), easing: 'cubic-bezier(.50, .12, .55, .95)' },
    { offset: 0.34, transform: follow(0.41, travelZoom) },
    { offset: 0.57, transform: follow(0.83, travelZoom), easing: 'cubic-bezier(.28, .08, .45, 1)' },
    { offset: VILLAGE_ARRIVAL, transform: follow(1, closeZoom * 0.87), easing: 'ease-out' },
    { offset: 0.75, transform: follow(1, closeZoom * 0.89), easing: 'cubic-bezier(.30, .02, .24, 1)' },
    { offset: 0.90, transform: overview },
    { offset: 1, transform: overview },
  ];
}

export function QuestFlyover({ tiles, width, height, start, onFinish, reducedMotion = false }: Props) {
  const prefersReducedMotion = useReducedMotionPreference();
  const skipMotion = reducedMotion || prefersReducedMotion;
  const sceneRef = useRef<HTMLDivElement>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const openingImageRef = useRef<HTMLImageElement>(null);
  const skipRef = useRef<HTMLButtonElement>(null);
  const finished = useRef(false);
  const finishCallback = useRef(onFinish);
  const [dialogueBeat, setDialogueBeat] = useState<DialogueBeat | null>(null);
  const startX = start.x;
  const startY = start.y;
  const startName = tiles.find(tile => tile.x === startX && tile.y === startY)?.name;

  useLayoutEffect(() => {
    finishCallback.current = onFinish;
  }, [onFinish]);

  const finish = useCallback(() => {
    if (finished.current) return;
    finished.current = true;
    finishCallback.current();
  }, []);

  useLayoutEffect(() => {
    if (skipMotion) {
      finish();
      return;
    }

    const sceneElement = sceneRef.current;
    const boardElement = boardRef.current;
    if (!sceneElement || !boardElement) return;
    const openingImage = openingImageRef.current;
    let animation: Animation | undefined;
    let artTimeout: number | undefined;
    let finishTimeout: number | undefined;
    const dialogueTimers: number[] = [];
    let playing = false;
    const measureFlight = () => flyoverKeyframes(sceneElement.clientWidth, sceneElement.clientHeight, width, height, startX, startY);

    const resize = () => {
      const frames = measureFlight();
      boardElement.style.transform = String(sceneElement.dataset.playing === 'still' ? frames[frames.length - 1].transform : frames[0].transform);
      if (animation && typeof KeyframeEffect !== 'undefined' && animation.effect instanceof KeyframeEffect) {
        animation.effect.setKeyframes(frames);
      }
    };

    const play = () => {
      if (playing || finished.current) return;
      playing = true;
      if (typeof boardElement.animate !== 'function') {
        sceneElement.dataset.playing = 'still';
        resize();
        setDialogueBeat('arrival');
        finishTimeout = window.setTimeout(finish, FLYOVER_MS * (1 - VILLAGE_ARRIVAL));
        return;
      }
      sceneElement.dataset.playing = 'true';
      animation = boardElement.animate(measureFlight(), { duration: FLYOVER_MS, fill: 'forwards' });
      animation.onfinish = finish;
      setDialogueBeat('opening');
      dialogueTimers.push(
        window.setTimeout(() => setDialogueBeat('journey'), FLYOVER_MS / 3),
        window.setTimeout(() => setDialogueBeat('arrival'), FLYOVER_MS * VILLAGE_ARRIVAL),
      );
      finishTimeout = window.setTimeout(finish, FLYOVER_MS + 250);
    };

    resize();
    skipRef.current?.focus({ preventScroll: true });
    window.addEventListener('resize', resize);
    if (!openingImage || (openingImage.complete && openingImage.naturalWidth > 0)) {
      play();
    } else {
      openingImage.addEventListener('load', play, { once: true });
      artTimeout = window.setTimeout(play, FIRST_ART_WAIT_MS);
    }

    return () => {
      openingImage?.removeEventListener('load', play);
      window.removeEventListener('resize', resize);
      window.clearTimeout(artTimeout);
      window.clearTimeout(finishTimeout);
      dialogueTimers.forEach(timer => window.clearTimeout(timer));
      animation?.cancel();
      delete sceneElement.dataset.playing;
    };
  }, [finish, height, skipMotion, startX, startY, width]);

  if (skipMotion) return null;

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      finish();
    } else if (event.key === 'Tab') {
      event.preventDefault();
      skipRef.current?.focus();
    }
  }

  const boardStyle = {
    '--tile-width': `${TILE_WIDTH}px`,
    '--tile-height': `${TILE_HEIGHT}px`,
    gridTemplateColumns: `repeat(${width}, var(--tile-width))`,
    gridTemplateRows: `repeat(${height}, var(--tile-height))`,
  } as CSSProperties;

  return (
    <div ref={sceneRef} className={styles.scene}
      role="dialog" aria-modal="true" aria-label="Realm flyover" onKeyDown={handleKeyDown}>
      <div ref={boardRef} className={styles.board} style={boardStyle} aria-hidden="true">
        {tiles.map(tile => {
          const [source, ...fallbacks] = tile.sources ?? [];
          const isOpening = tile.x === width - 1 && tile.y === 0;
          const isStart = tile.x === startX && tile.y === startY;
          const diagonalProgress = (width - 1 - tile.x) / Math.max(1, width - 1 - startX);
          const nearPath = Math.abs(tile.y - startY * diagonalProgress) <= 2;
          return (
            <div key={`${tile.x},${tile.y}`} className={styles.tile} data-start={isStart || undefined}
              style={{ gridColumn: tile.x + 1, gridRow: tile.y + 1 }}>
              {source && (
                <img ref={isOpening ? openingImageRef : undefined} src={source} data-fallbacks={fallbacks.join('|')}
                  onError={decorativeImageError} alt="" draggable={false} decoding="async"
                  {...{ fetchpriority: isOpening || isStart ? 'high' : nearPath ? 'auto' : 'low' }} />
              )}
            </div>
          );
        })}
      </div>
      <div className={styles.vignette} aria-hidden="true" />
      <div className={styles.captions}>
        {startName && dialogueBeat === 'arrival' && <div className={styles.arrival} aria-hidden="true">{startName}</div>}
        <div role="status" aria-atomic="true">
          {dialogueBeat && (
            <div className={styles.dialogue}>
              <div className={styles.speaker}>{AVATAR_QUEST_PROLOGUE.speaker}</div>
              <p key={dialogueBeat}>“{AVATAR_QUEST_PROLOGUE.flyover[dialogueBeat]}”</p>
            </div>
          )}
        </div>
      </div>
      <button ref={skipRef} className={styles.skip} type="button" onClick={finish}>Skip flyover</button>
    </div>
  );
}
