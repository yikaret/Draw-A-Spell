import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
// MANUAL GUIDE: This is the browser entry point. App chooses the lobby or game;
// the style imports below load in order, with the lobby sheet scoped to the lobby.
// For editing and testing directions, see docs/manual-maintenance.md.
import './ui/presentation/twoPointFiveD.css'
import './ui/presentation/portraitRefinement.css'
import './ui/presentation/mobileLobby.css'
import './ui/lobby/lobby.css'
import './ui/lobby/deckWorkshop.css'
import './ui/lobby/deckWorkshopTools.css'

const el = document.getElementById('root')
if (!el) throw new Error('Missing #root element')

// Note: no StrictMode here. The game engine mutates stateful objects; StrictMode
// would intentionally double-invoke certain lifecycles in dev, which can cause
// duplicate game mutations.
createRoot(el).render(
  <React.Fragment>
    <App />
  </React.Fragment>,
)
