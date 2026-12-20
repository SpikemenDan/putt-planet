/** Dev-server endpoint for the F1 developer chat. `apply: 'serve'` keeps it out of every build, and `vite preview` has no endpoint. */
import { NOTES_DIR, saveNote } from './notes.mjs';

export const NOTES_ENDPOINT = '/__devnotes';
const MAX_BYTES = 32 * 1024 * 1024;
const LOOPBACK = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/;

/** Only the game page itself may write: a loopback host, the same origin, and a JSON body (so a form on another site cannot post). */
export function refusal({ method, headers }) {
  if (method !== 'POST') return [405, 'Use POST'];
  if (!LOOPBACK.test(headers.host ?? '')) return [403, 'Developer notes are only accepted on this computer'];
  let origin = null;
  try { origin = new URL(headers.origin).host; } catch { /* missing or malformed */ }
  if (origin !== headers.host) return [403, 'Developer notes are only accepted from the game page'];
  if (!/^application\/json\b/.test(headers['content-type'] ?? '')) return [415, 'Send JSON'];
  return null;
}

export function devNotes({ root } = {}) {
  let noteRoot = root;
  return {
    name: 'putt-planet-devnotes',
    apply: 'serve',
    config: () => ({ server: { watch: { ignored: [`**/${NOTES_DIR}/**`] } } }), // saving a note must not reload the game
    configResolved(config) { noteRoot ??= config.root; },
    configureServer(server) {
      server.middlewares.use(NOTES_ENDPOINT, (req, res) => {
        const reply = (status, body) => { res.statusCode = status; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(body)); };
        const refused = refusal(req);
        if (refused) { req.resume(); reply(refused[0], { error: refused[1] }); return; }
        const chunks = [];
        let size = 0;
        req.on('data', chunk => { size += chunk.length; if (size <= MAX_BYTES) chunks.push(chunk); else chunks.length = 0; });
        req.on('end', () => {
          if (size > MAX_BYTES) { reply(413, { error: 'The screenshot is too large' }); return; }
          try {
            const id = saveNote(noteRoot, JSON.parse(Buffer.concat(chunks).toString('utf8')));
            server.config.logger.info(`Developer note saved: ${NOTES_DIR}/${id}.json`);
            reply(200, { id });
          } catch (error) { reply(400, { error: error.message }); }
        });
      });
    },
  };
}
