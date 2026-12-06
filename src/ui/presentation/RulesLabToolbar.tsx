import React from 'react';

/** Editor controls stay in normal flow. Landscape also puts its fullscreen
 * control here so it stays visible when the ordinary game controls are folded;
 * portrait already mounts the same control beside the camera. */
export function RulesLabToolbar({running,ready,canRun,onMode,onCards,onTools,displayControl}:{
  running:boolean; ready:boolean; canRun:boolean; onMode:()=>void; onCards:()=>void; onTools:()=>void;
  displayControl?: React.ReactNode;
}) {
  return <div className="judge-realm-bar" role="group" aria-label="Rules Lab controls">
    <span className="judge-realm-bar__mode">{running ? 'Rules on' : 'Realm setup'}
      {!running && <small className="judge-realm-bar__hint">Tap a tile to edit</small>}
    </span>
    <button type="button" className="btn judge-lab-primary" disabled={!ready || (!running && !canRun)} onClick={onMode}>
      {running ? 'Pause to edit' : 'Run with rules'}
    </button>
    {!running && <button type="button" className="btn" disabled={!ready} onClick={onCards}>Cards &amp; zones</button>}
    <button type="button" className="btn" aria-haspopup="dialog" onClick={onTools}>Lab tools</button>
    {displayControl}
  </div>;
}
