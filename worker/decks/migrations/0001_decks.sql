CREATE TABLE decks (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  decklist TEXT NOT NULL,
  notes TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
