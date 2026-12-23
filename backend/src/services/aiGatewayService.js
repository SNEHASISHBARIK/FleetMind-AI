import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { AuthError } from '../utils/authError.js';
import { aiOrigin as base } from '../config/ai.js';
const unavailable = () =>
  new AuthError(
    503,
    'Start the FleetMind Python AI service on its configured port. Check the private bridge setup.',
    'AI_SERVICE_UNAVAILABLE',
  );
function secret() {
  try {
    const key = readFileSync(join(homedir(), '.fleetmind-ai', 'command-bridge.key'), 'utf8').trim();
    if (/^[a-f0-9]{64}$/.test(key)) return key;
  } catch {}
  throw unavailable();
}
export function createGateway(request = fetch, key = secret) {
  return {
    async health() {
      try {
        const r = await request(base + '/health', {
          headers: { Authorization: 'Bearer ' + key() },
          signal: AbortSignal.timeout(1200),
          redirect: 'error',
        });
        const d = await r.json();
        return { connected: r.ok && d.status === 'ok', gemini: r.ok && d.geminiConfigured === true };
      } catch {
        return { connected: false, gemini: false };
      }
    },
    async command(payload) {
      let r, d;
      try {
        r = await request(base + '/v1/command', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + key(), 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(45000),
          redirect: 'error',
        });
        d = await r.json();
      } catch {
        throw unavailable();
      }
      if (r.status === 503 && d?.detail === 'GEMINI_NOT_CONFIGURED')
        throw new AuthError(
          503,
          'Configure your Gemini model and API key in ai-service/.env. Local mode is still available.',
          'GEMINI_NOT_CONFIGURED',
        );
      if (r.status === 502 && d?.detail === 'GEMINI_FAILED')
        throw new AuthError(
          502,
          'Gemini could not respond. Check your model, key or quota, or use local mode.',
          'GEMINI_FAILED',
        );
      if (
        !r.ok ||
        typeof d?.answer !== 'string' ||
        !d.answer.trim() ||
        d.answer.length > 6000 ||
        !['LOCAL', 'GEMINI'].includes(d.source) ||
        d.source !== payload.mode
      )
        throw unavailable();
      return { answer: d.answer, source: d.source };
    },
  };
}
export const aiGateway = createGateway();
