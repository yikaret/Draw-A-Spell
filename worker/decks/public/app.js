import { collectionForDrawASpell } from './decklist-copy.js';

const get = id => document.getElementById(id);
const editor = get('editor');
const nameField = get('name');
const listField = get('list');
const notesField = get('notes');
const status = get('status');
const deckList = get('decks');
let decks = [];
let selected = null;
let dirty = false;
let saving = false;

async function api(path = '', options) {
  const response = await fetch('/api/decks' + path, options);
  if (response.status === 204) return;
  const data = await response.json();
  if (!response.ok) throw new Error(data.error ?? 'The request failed.');
  return data;
}

function renderLibrary() {
  const query = get('search').value.trim().toLowerCase();
  const visible = decks.filter(deck => deck.name.toLowerCase().includes(query));
  deckList.replaceChildren();
  for (const deck of visible) {
    const row = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'deck-link';
    button.textContent = deck.name;
    if (deck.id === selected) button.setAttribute('aria-current', 'true');
    button.addEventListener('click', () => openDeck(deck));
    row.append(button);
    deckList.append(row);
  }
  get('empty').textContent = visible.length ? '' : query ? 'No decks match your search.' : 'No decks saved yet.';
  get('empty').hidden = Boolean(visible.length);
}

function openDeck(deck, force = false) {
  if (!force && (saving || (dirty && !confirm('Discard unsaved changes?')))) return;
  selected = deck?.id ?? null;
  nameField.value = deck?.name ?? '';
  listField.value = deck?.decklist ?? '';
  notesField.value = deck?.notes ?? '';
  get('delete').hidden = !selected;
  dirty = false;
  editor.hidden = false;
  status.textContent = '';
  get('manual-copy').hidden = true;
  renderLibrary();
}

function setBusy(value) {
  saving = value;
  get('save').disabled = value;
  get('delete').disabled = value;
  for (const field of [nameField, listField, notesField]) field.readOnly = value;
}

editor.addEventListener('input', event => {
  if (event.target === get('manual-copy-text')) return;
  dirty = true;
  get('manual-copy').hidden = true;
});
window.addEventListener('beforeunload', event => {
  if (!dirty) return;
  event.preventDefault();
  event.returnValue = '';
});
get('search').addEventListener('input', renderLibrary);
get('new').addEventListener('click', () => {
  openDeck(null);
  if (!selected && !dirty) nameField.focus();
});

editor.addEventListener('submit', async event => {
  event.preventDefault();
  if (saving) return;
  setBusy(true);
  try {
    const deck = await api(selected ? '/' + selected : '', {
      method: selected ? 'PUT' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: nameField.value, decklist: listField.value, notes: notesField.value }),
    });
    decks = [deck, ...decks.filter(old => old.id !== deck.id)];
    openDeck(deck, true);
    status.textContent = 'Deck saved.';
  } catch (err) {
    status.textContent = err.message;
  } finally {
    setBusy(false);
  }
});

get('delete').addEventListener('click', async () => {
  if (!selected || saving || !confirm('Delete this deck from your library?')) return;
  setBusy(true);
  try {
    await api('/' + selected, { method: 'DELETE' });
    decks = decks.filter(deck => deck.id !== selected);
    openDeck(decks[0], true);
    status.textContent = 'Deck deleted.';
  } catch (err) {
    status.textContent = err.message;
  } finally {
    setBusy(false);
  }
});

async function copyText(value) {
  const fallback = get('manual-copy');
  fallback.hidden = true;
  if (!value.trim()) {
    status.textContent = 'There is nothing to copy.';
    return;
  }
  try {
    await navigator.clipboard.writeText(value);
    status.textContent = 'Copied.';
  } catch {
    const field = get('manual-copy-text');
    field.value = value;
    fallback.hidden = false;
    field.focus();
    field.select();
    status.textContent = 'Clipboard access is unavailable. Copy the selected text manually.';
  }
}
get('copy').addEventListener('click', () => copyText(listField.value));
get('copy-collection').addEventListener('click', () => copyText(collectionForDrawASpell(listField.value)));

try {
  decks = await api();
  if (editor.hidden) openDeck(decks[0]);
  else renderLibrary();
} catch (err) {
  get('empty').textContent = 'Saved decks could not be loaded.';
  status.textContent = err.message;
}
