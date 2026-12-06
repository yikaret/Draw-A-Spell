import { useEffect, useRef, type ReactNode } from 'react';

type LobbyMode = 'local' | 'online';

// MANUAL GUIDE: Shared layout for the landing, Local and Online screens.
// Change navigation labels and layout here; App.tsx's Landing supplies the
// screen contents and the actions a button calls.
export function LobbyShell({
  mode, title, description, logo, artwork, profile, onProfile, onMode, onDecks, onLearn, utility, children, hideHero,
  page = 'play', onPlay,
}: {
  mode: LobbyMode;
  page?: 'play' | 'decks';
  title: string;
  description: string;
  logo: string;
  artwork?: string;
  hideHero?: boolean;
  profile: string;
  onProfile: () => void;
  onMode: (mode: LobbyMode) => void;
  onPlay?: () => void;
  onDecks: () => void;
  onLearn: () => void;
  utility?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="lobby-ui" data-lobby-page={page}>
      <header className="lobby-header">
        <div className="lobby-header-inner">
          <img className="lobby-logo" src={logo} alt="DrawASpell" />
          <nav className="lobby-nav" aria-label="Main navigation">
            <button type="button" className="lobby-btn is-subtle" aria-current={page === 'play' ? 'page' : undefined} onClick={onPlay ?? (() => onMode(mode))}>Play</button>
            <button type="button" className="lobby-btn is-subtle" aria-current={page === 'decks' ? 'page' : undefined} onClick={onDecks}>Decks</button>
            <button type="button" className="lobby-btn is-subtle" aria-haspopup="dialog" onClick={onLearn}>Learn</button>
          </nav>
          <button type="button" className="lobby-btn lobby-profile" onClick={onProfile} aria-label={`Profile: ${profile}`}>
            <span className="lobby-profile-mark" aria-hidden="true">{profile.charAt(0).toUpperCase()}</span>
            <span className="lobby-profile-name">{profile}</span>
          </button>
        </div>
      </header>
      <main className="lobby-main">
        {!hideHero && <div className="lobby-hero">
          {artwork && <span className="lobby-hero-art" aria-hidden="true"><img src={artwork} alt="" /></span>}
          <div className="lobby-hero-copy">
            <h1>{title}</h1>
            <p>{description}</p>
          </div>
        </div>}
        {page === 'play' && <div className="lobby-mode-row">
          <div className="lobby-switch" role="group" aria-label="Play location">
            <button type="button" className="lobby-btn" aria-pressed={mode === 'local'} onClick={() => onMode('local')}>Local play</button>
            <button type="button" className="lobby-btn" aria-pressed={mode === 'online'} onClick={() => onMode('online')}>Online lobby</button>
          </div>
          {utility}
        </div>}
        <div className="lobby-content">{children}</div>
      </main>
    </div>
  );
}

// MANUAL GUIDE: Wrapper for the lobby's Learn list and chat drawer. The
// browser handles modal focus; the parent's onClose decides when to remove it.
export function LobbyDialog({
  id, title, onClose, drawer = false, className, children,
}: {
  id: string;
  title: string;
  onClose: () => void;
  drawer?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    el.showModal();
    return () => { if (el.open) el.close(); };
  }, []);

  return (
    <dialog
      ref={dialog}
      id={id}
      className={`lobby-dialog${drawer ? ' lobby-chat-drawer' : ''}${className ? ` ${className}` : ''}`}
      aria-labelledby={`${id}-title`}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div className="lobby-dialog-content">
        <header className="lobby-dialog-header">
          <h2 id={`${id}-title`}>{title}</h2>
          <button type="button" className="lobby-btn is-subtle" onClick={onClose}>Close</button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
