const encoder = new TextEncoder();
const fields = 'id, name, decklist, notes, updated_at';

function protect(response) {
  const secured = new Response(response.body, response);
  secured.headers.set('Cache-Control', 'private, no-store');
  secured.headers.set('X-Content-Type-Options', 'nosniff');
  secured.headers.set('X-Robots-Tag', 'noindex, nofollow');
  secured.headers.set('Content-Security-Policy', "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
  return secured;
}

async function authenticate(request, password) {
  const supplied = request.headers.get('Authorization') ?? '';
  if (!supplied.startsWith('Basic ') || supplied.length > 512) return false;
  const expected = 'Basic ' + btoa('owner:' + password);
  const [left, right] = await Promise.all([supplied, expected].map(async value =>
    new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value)))));
  let difference = 0;
  for (let index = 0; index < left.length; index++) difference |= left[index] ^ right[index];
  return difference === 0;
}

function error(message, status) {
  return Response.json({ error: message }, { status });
}

async function handleApi(request, db, url) {
  const match = url.pathname.match(/^\/api\/decks(?:\/([\w-]+))?$/);
  if (!match) return error('Page not found.', 404);
  const id = match[1];
  if (request.method === 'GET' && !id) {
    const { results } = await db.prepare(`SELECT ${fields} FROM decks ORDER BY updated_at DESC, id`).all();
    return Response.json(results);
  }
  if (request.headers.get('Origin') !== url.origin) return error('Open the library to make changes.', 403);
  if (request.method === 'DELETE' && id) {
    const { meta } = await db.prepare('DELETE FROM decks WHERE id = ?').bind(id).run();
    return meta.changes ? new Response(null, { status: 204 }) : error('Deck not found.', 404);
  }
  if (!((request.method === 'POST' && !id) || (request.method === 'PUT' && id))) {
    return error('Method not allowed.', 405);
  }
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type') ?? '')) return error('Expected JSON.', 415);
  const raw = await request.text();
  if (raw.length > 50000) return error('This deck is too large to save.', 413);
  const value = JSON.parse(raw);
  const { name, decklist, notes } = value ?? {};
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 120 ||
      typeof decklist !== 'string' || !decklist.trim() || decklist.length > 20000 ||
      typeof notes !== 'string' || notes.length > 10000) {
    return error('Enter a deck name and list within the size limits.', 400);
  }
  const values = [name.trim(), decklist.trim(), notes.trim()];
  const saved = id
    ? await db.prepare(`UPDATE decks SET name = ?, decklist = ?, notes = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ? RETURNING ${fields}`).bind(...values, id).first()
    : await db.prepare(`INSERT INTO decks (name, decklist, notes, id) VALUES (?, ?, ?, ?) RETURNING ${fields}`).bind(...values, crypto.randomUUID()).first();
  return saved ? Response.json(saved, { status: id ? 200 : 201 }) : error('Deck not found.', 404);
}

export default {
  async fetch(request, env) {
    if (!env.DECKS_PASSWORD || !await authenticate(request, env.DECKS_PASSWORD)) {
      return protect(new Response('Sign in to your private deck library.', {
        status: 401,
        headers: { 'WWW-Authenticate': 'Basic realm="DrawASpell Deck Library", charset="UTF-8"' },
      }));
    }
    const url = new URL(request.url);
    try {
      if (url.pathname.startsWith('/api/')) return protect(await handleApi(request, env.DECKS, url));
      return protect(await env.ASSETS.fetch(request));
    } catch (err) {
      return protect(err instanceof SyntaxError ? error('Invalid JSON.', 400) : error('The library could not complete that request.', 500));
    }
  },
};
