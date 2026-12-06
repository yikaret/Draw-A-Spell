import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Card } from '../App';
import styles from './QuestCardReview.module.css';

export type QuestCardFaceRenderer = (card: Card) => ReactNode;

type QuestCardReviewProps = {
  card: Card;
  details?: string;
  renderCardFace: QuestCardFaceRenderer;
  children?: ReactNode;
  artOnly?: boolean;
  showBriefly?: boolean;
};

const CARD_RATIO = 63 / 88;
const VIEWPORT_INSET = 12;
const PREVIEW_GAP = 6;

function previewPosition(trigger: HTMLElement, fan: boolean) {
  const rect = trigger.getBoundingClientRect();
  const bounds = (fan ? trigger.closest('ul')?.getBoundingClientRect() : null) ?? rect;
  const right = bounds.right + PREVIEW_GAP;
  const left = bounds.left - PREVIEW_GAP;
  const rightSpace = window.innerWidth - VIEWPORT_INSET - right;
  const leftSpace = left - VIEWPORT_INSET;
  const idealWidth = Math.min(240, (window.innerHeight - VIEWPORT_INSET * 2) * CARD_RATIO);

  if (fan && Math.max(rightSpace, leftSpace) < idealWidth) {
    const below = bounds.bottom + PREVIEW_GAP;
    const above = bounds.top - PREVIEW_GAP;
    const roomBelow = window.innerHeight - VIEWPORT_INSET - below;
    const roomAbove = above - VIEWPORT_INSET;
    const showBelow = roomBelow * CARD_RATIO >= idealWidth || roomBelow >= roomAbove;
    const width = Math.min(idealWidth, window.innerWidth - VIEWPORT_INSET * 2,
      (showBelow ? roomBelow : roomAbove) * CARD_RATIO);
    if (width <= 0) return null;
    const centered = rect.left + (rect.width - width) / 2;
    return {
      width,
      left: Math.max(VIEWPORT_INSET, Math.min(centered, window.innerWidth - width - VIEWPORT_INSET)),
      top: showBelow ? below : above - width / CARD_RATIO,
    };
  }

  const showOnRight = rightSpace >= idealWidth || rightSpace >= leftSpace;
  const width = Math.min(idealWidth, showOnRight ? rightSpace : leftSpace);
  if (width <= 0) return null;
  const height = width / CARD_RATIO;
  return {
    width,
    left: showOnRight ? right : left - width,
    top: Math.max(VIEWPORT_INSET, Math.min(rect.top, window.innerHeight - height - VIEWPORT_INSET)),
  };
}

export function QuestCardReview({ card, details, renderCardFace, children, artOnly = false, showBriefly = false }: QuestCardReviewProps) {
  const id = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const leaveTimer = useRef<number | undefined>(undefined);
  const [preview, setPreview] = useState<(NonNullable<ReturnType<typeof previewPosition>> & { automatic?: boolean }) | null>(null);
  const [inspecting, setInspecting] = useState(false);
  const rules = artOnly ? undefined : card.text?.trim();

  useEffect(() => () => window.clearTimeout(leaveTimer.current), []);

  useEffect(() => {
    const hideAutomatic = () => setPreview(current => current?.automatic ? null : current);
    const trigger = triggerRef.current;
    if (!showBriefly || !trigger) {
      hideAutomatic();
      return;
    }
    const { top, bottom } = trigger.getBoundingClientRect();
    if (top >= window.innerHeight || bottom <= 0) return;
    const position = previewPosition(trigger, artOnly);
    if (!position) return;
    setPreview({ ...position, automatic: true });
    const timer = window.setTimeout(hideAutomatic, 2400);
    return () => window.clearTimeout(timer);
  }, [showBriefly, artOnly]);

  useEffect(() => {
    if (!preview) return;
    const hide = () => setPreview(null);
    const dismiss = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      hide();
    };
    window.addEventListener('keydown', dismiss, true);
    window.addEventListener('resize', hide);
    window.addEventListener('scroll', hide, true);
    return () => {
      window.removeEventListener('keydown', dismiss, true);
      window.removeEventListener('resize', hide);
      window.removeEventListener('scroll', hide, true);
    };
  }, [preview]);

  useEffect(() => {
    if (inspecting && !dialogRef.current?.open) dialogRef.current?.showModal();
  }, [inspecting]);

  function showPreview() {
    window.clearTimeout(leaveTimer.current);
    if (!inspecting && triggerRef.current) setPreview(previewPosition(triggerRef.current, artOnly));
  }

  function leavePreview() {
    window.clearTimeout(leaveTimer.current);
    if (!triggerRef.current?.matches(':focus-visible')) {
      leaveTimer.current = window.setTimeout(() => setPreview(null), 150);
    }
  }

  return (
    <div className={artOnly ? undefined : styles.review}>
      <div className={styles.thumbnail}>
        <div className={styles.face} aria-hidden="true">{renderCardFace(card)}</div>
        <button ref={triggerRef} type="button" aria-label={`Preview ${card.name}`} aria-haspopup="dialog"
          onPointerEnter={event => { if (event.pointerType !== 'touch') showPreview(); }}
          onPointerLeave={leavePreview}
          onFocus={event => { if (event.currentTarget.matches(':focus-visible')) showPreview(); }}
          onBlur={event => { if (!event.currentTarget.matches(':hover')) setPreview(null); }}
          onClick={() => {
            setPreview(null);
            setInspecting(true);
          }} />
      </div>
      {!artOnly && <div className={styles.summary}>
        <strong>{card.name}</strong>
        {details && <span className={styles.details}>{details}</span>}
        {rules && <span className={styles.rules}>{rules}</span>}
      </div>}
      {children && <div className={styles.action}>{children}</div>}
      {preview && !inspecting && createPortal(
        <div className={styles.hover} data-automatic={preview.automatic || undefined}
          style={{ width: preview.width, left: preview.left, top: preview.top }} aria-hidden="true"
          onPointerEnter={() => window.clearTimeout(leaveTimer.current)} onPointerLeave={leavePreview}>
          <div className={styles.face}>{renderCardFace(card)}</div>
        </div>, document.body,
      )}
      {inspecting && createPortal(
        <dialog ref={dialogRef} className={styles.dialog} aria-labelledby={id}
          onClose={() => { setInspecting(false); setPreview(null); }}
          onClick={event => {
            event.stopPropagation();
            if (event.target === event.currentTarget) event.currentTarget.close();
          }}>
          <div className={styles.dialogContent}>
            <header>
              <h2 id={id}>{card.name}</h2>
              <button type="button" className={styles.close} autoFocus onClick={() => dialogRef.current?.close()}>Close</button>
            </header>
            <div className={styles.fullFace} aria-hidden="true"><div className={styles.face}>{renderCardFace(card)}</div></div>
            {!artOnly && details && <p className={styles.details}>{details}</p>}
            {rules && <p className={styles.rules}>{rules}</p>}
          </div>
        </dialog>, document.body,
      )}
    </div>
  );
}
