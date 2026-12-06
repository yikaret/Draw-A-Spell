import React from 'react'

type BoardOptionsPanelProps = {
  id: string
  label: string
  buttonRef: React.Ref<HTMLButtonElement>
  actions: readonly { label: string; onClick: () => void; disabled?: boolean; title?: string; attack?: boolean }[]
  style: React.CSSProperties
  onHide: () => void
}

export function BoardOptionsPanel({ id, label, actions, style, buttonRef, onHide }: BoardOptionsPanelProps) {
  return (
    <div id={id} className="so-board-action-stack so-board-tile-actions so-board-options-panel" role="group"
      aria-label={`Options for ${label}`} style={style} data-board-interactive="true"
      onClick={event => event.stopPropagation()} onWheel={event => event.stopPropagation()}
      onKeyDown={event => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        onHide();
      }}>
      <header>
        <strong>{label}</strong>
        <button ref={buttonRef} type="button" className="so-target-magnet-intent"
          aria-label={`Hide options for ${label}`} aria-expanded={true} aria-controls={id}
          onClick={onHide}>Hide</button>
      </header>
      {/* Keep Hide visible; only the action list may scroll over the realm. */}
      <div className="so-board-options-panel__rows">
        {actions.map((action, index) => (
          <button key={`${action.label}:${index}`} type="button"
            className={`so-target-magnet-intent so-attack-stack-target${action.attack ? ' attack' : ''}`}
            title={action.title} disabled={action.disabled} onClick={action.onClick}>
            {action.label}
          </button>
        ))}
      </div>
    </div>
  )
}
