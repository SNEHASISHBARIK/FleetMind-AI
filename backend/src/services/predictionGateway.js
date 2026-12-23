import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { AuthError } from '../utils/authError.js';
import { aiOrigin } from '../config/ai.js';
const base = aiOrigin + '/v1/predictions';
const unavailable = () =>
  new AuthError(
    503,
    'Restart the local Python AI service with the predictions module.',
    'PREDICTION_MODEL_UNAVAILABLE',
  );
function key() {
  try {
    const secret = readFileSync(join(homedir(), '.fleetmind-ai', 'command-bridge.key'), 'utf8').trim();
    if (/^[a-f0-9]{64}$/.test(secret)) return secret;
  } catch {}
  throw unavailable();
}
const reasons = new Set([
  'INVALID_LEAD_TIME',
  'TOO_FEW_DELIVERIES',
  'TOO_FEW_TIME_SEPARATED_DELIVERIES',
  'TOO_FEW_BOTH_OUTCOMES',
  'NO_LEAD_TIME_VARIATION',
  'BASELINE_NOT_IMPROVED',
  'OUTSIDE_TRAINING_RANGE',
]);
const count = (n) => Number.isInteger(n) && n >= 0 && n <= 2000;
const ratio = (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1;
export function safeModel(d) {
  if (!d || !count(d.samples)) throw unavailable();
  const out = { method: d.method, samples: d.samples };
  if (d.method === 'INSUFFICIENT_DATA') {
    if (!reasons.has(d.reason)) throw unavailable();
    out.reason = d.reason;
  } else if (d.method === 'ML_LOGISTIC') {
    if (
      !ratio(d.lateScore) ||
      !ratio(d.brier) ||
      !ratio(d.baselineBrier) ||
      d.brier >= d.baselineBrier ||
      !count(d.trainSamples) ||
      !count(d.testSamples) ||
      d.trainSamples < 30 ||
      d.testSamples < 10 ||
      d.modelVersion !== 'lead-time-logistic-v1'
    )
      throw unavailable();
    Object.assign(out, { lateScore: d.lateScore, modelVersion: d.modelVersion });
  } else throw unavailable();
  for (const field of ['trainSamples', 'testSamples']) if (count(d[field])) out[field] = d[field];
  for (const field of ['brier', 'baselineBrier']) if (ratio(d[field])) out[field] = d[field];
  return out;
}
export function createPredictionGateway(request = fetch, secret = key) {
  return {
    async health() {
      try {
        const r = await request(base + '/health', {
          headers: { Authorization: 'Bearer ' + secret() },
          signal: AbortSignal.timeout(1000),
          redirect: 'error',
        });
        const d = await r.json();
        return r.ok && d.status === 'ok' && d.modelVersion === 'lead-time-logistic-v1';
      } catch {
        return false;
      }
    },
    async delay(body) {
      try {
        const r = await request(base + '/delay', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + secret(), 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(8000),
          redirect: 'error',
        });
        if (!r.ok) throw unavailable();
        return safeModel(await r.json());
      } catch {
        throw unavailable();
      }
    },
  };
}
export const predictionGateway = createPredictionGateway();
