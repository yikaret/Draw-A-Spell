import { useCallback, useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import type { DeckBuildZone } from './DeckBuildTrays';
import { findDeckDropZone } from './deckWorkshopPlacement';

type Track<T> = { card: T; id: number; startX: number; startY: number; x: number; y: number; dragging: boolean };

/** Touch drag starts on a dedicated grip so card art and the page still scroll normally. */
export function useDeckWorkshopDrag<T>({
  onStart, onDrop,
}: {
  onStart: () => void;
  onDrop: (card: T, zone: DeckBuildZone | null) => void;
}) {
  const workbench = useRef<HTMLDivElement>(null);
  const ghost = useRef<HTMLDivElement | null>(null);
  const tracking = useRef<Track<T> | null>(null);
  const suppressClick = useRef(false);
  const scrollAnimation = useRef<number | null>(null);
  const [dragging, setDragging] = useState<T | null>(null);
  const [hoveredZone, setHoveredZone] = useState<DeckBuildZone | null>(null);

  const zoneAt = (x: number, y: number) => workbench.current ? findDeckDropZone(document, workbench.current, x, y) : null;
  const placeGhost = (el: HTMLDivElement | null) => {
    ghost.current = el;
    if (el && tracking.current) {
      const { x, y } = tracking.current;
      el.style.translate = `${x}px ${y}px`;
    }
  };

  const stop = useCallback(() => {
    if (scrollAnimation.current != null) cancelAnimationFrame(scrollAnimation.current);
    scrollAnimation.current = null;
    tracking.current = null;
    setDragging(null);
    setHoveredZone(null);
  }, []);

  const autoScroll = () => {
    const pointer = tracking.current;
    if (!pointer?.dragging) return;
    const height = document.documentElement.clientHeight;
    const edge = 56;
    // Don't scroll away a target you're already pointed at.
    const step = zoneAt(pointer.x, pointer.y) ? 0 :
      pointer.y < edge ? -Math.ceil((edge - pointer.y) / 4) :
        pointer.y > height - edge ? Math.ceil((pointer.y - (height - edge)) / 4) : 0;
    if (step) {
      window.scrollBy({ top: step, behavior: 'instant' });
      setHoveredZone(zoneAt(pointer.x, pointer.y));
    }
    scrollAnimation.current = requestAnimationFrame(autoScroll);
  };

  useEffect(() => () => {
    if (scrollAnimation.current != null) cancelAnimationFrame(scrollAnimation.current);
  }, []);

  const start = (event: PointerEvent<HTMLButtonElement>, card: T, grip = false) => {
    if (event.button !== 0 || !event.isPrimary) return;
    suppressClick.current = false;
    if (!grip && event.pointerType === 'touch') return;
    const { clientX: x, clientY: y, pointerId: id } = event;
    event.currentTarget.setPointerCapture(id);
    tracking.current = { card, id, startX: x, startY: y, x, y, dragging: false };
  };

  const move = (event: PointerEvent<HTMLButtonElement>) => {
    const pointer = tracking.current;
    if (!pointer || pointer.id !== event.pointerId) return;
    const { clientX: x, clientY: y } = event;
    pointer.x = x;
    pointer.y = y;
    if (!pointer.dragging) {
      if (Math.hypot(x - pointer.startX, y - pointer.startY) < 7) return;
      pointer.dragging = true;
      suppressClick.current = true;
      onStart();
      setDragging(pointer.card);
      scrollAnimation.current = requestAnimationFrame(autoScroll);
    }
    if (event.cancelable) event.preventDefault();
    if (ghost.current) ghost.current.style.translate = `${x}px ${y}px`;
    setHoveredZone(zoneAt(x, y));
  };

  const finish = (event: PointerEvent<HTMLButtonElement>) => {
    const pointer = tracking.current;
    if (!pointer || pointer.id !== event.pointerId) return;
    if (pointer.dragging) {
      const zone = zoneAt(event.clientX, event.clientY);
      stop();
      onDrop(pointer.card, zone);
    } else {
      tracking.current = null;
    }
  };

  const cancel = (event: PointerEvent<HTMLButtonElement>) => {
    if (tracking.current?.id === event.pointerId) stop();
  };

  return {
    workbench, placeGhost, dragging, hoveredZone, stop,
    bind: (card: T, grip = false) => ({
      onPointerDown: (event: PointerEvent<HTMLButtonElement>) => start(event, card, grip),
      onPointerMove: move,
      onPointerUp: finish,
      onPointerCancel: cancel,
      onLostPointerCapture: cancel,
    }),
    ignoreClick: (source: MouseEvent<HTMLButtonElement>) => {
      if (source.detail === 0) return false; // Keyboard/assistive activation.
      const ignored = suppressClick.current;
      suppressClick.current = false;
      return ignored;
    },
  };
}
