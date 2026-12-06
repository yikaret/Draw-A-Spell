import { useEffect, useId, useRef } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import styles from './QuestPrologue.module.css';

type PrologueReply = string | { before: string; emphasis: string; after: string };

type PrologueScript = {
  speaker: string;
  opening: string;
  choices: readonly { id: string; label: string; response: PrologueReply }[];
  farewell: string;
  continueLabel: string;
};

type Props = {
  script: PrologueScript;
  portrait?: ReactNode;
  selectedId?: string | null;
  onChoose: (id: string) => void;
  onBack: () => void;
  onBegin: () => void;
};

export function QuestPrologue({ script, portrait, selectedId, onChoose, onBack, onBegin }: Props) {
  const choice = script.choices.find(entry => entry.id === selectedId);
  const speakerHeading = useRef<HTMLHeadingElement>(null);
  const speechId = useId();
  const text = choice ? choice.response : script.opening;

  useEffect(() => {
    speakerHeading.current?.focus();
  }, [choice?.id]);

  function keepFocusInDialogue(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Tab') return;
    const controls = event.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)');
    const first = controls[0];
    const last = controls[controls.length - 1];
    if (event.shiftKey && (event.target === first || event.target === speakerHeading.current)) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && event.target === last) {
      event.preventDefault();
      first?.focus();
    }
  }

  return (
    <div className={styles.prologue} onKeyDown={keepFocusInDialogue}>
      <div className={styles.scene}>
        <div className={styles.portrait} aria-hidden="true">
          {portrait ?? <span>{script.speaker.charAt(0)}</span>}
        </div>
        <div className={styles.dialogue}>
          <h2 ref={speakerHeading} className={styles.speaker} tabIndex={-1} aria-describedby={speechId}>
            {script.speaker}
          </h2>
          <div id={speechId} className={styles.speech}>
            {choice && <p className={styles.question}>“{choice.label}”</p>}
            {typeof text === 'string'
              ? text.split(/\n\s*\n/).map((paragraph, index) => <p key={index}>{paragraph}</p>)
              : <p>{text.before}<em>{text.emphasis}</em>{text.after}</p>}
            <p>{script.farewell}</p>
          </div>
        </div>
      </div>
      {!choice && (
        <div className={styles.choices} role="group" aria-label="Dialogue choices">
          {script.choices.map(entry => (
            <button key={entry.id} type="button" className={styles.choice} onClick={() => onChoose(entry.id)}>
              {entry.label}
            </button>
          ))}
        </div>
      )}
      <div className={styles.actions}>
        {choice && <button type="button" className={styles.choice} onClick={onBack}>Ask another question</button>}
        <button type="button" className="btn" onClick={onBegin}>{script.continueLabel}</button>
      </div>
    </div>
  );
}
