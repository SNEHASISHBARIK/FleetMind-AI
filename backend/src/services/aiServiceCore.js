import { AuthError } from '../utils/authError.js';
import { aiRepository } from '../repositories/aiRepository.js';
export function createAIService(db, gateway) {
  const repo = aiRepository(db);
  return {
    async overview(org) {
      const [facts, service] = await Promise.all([repo.snapshot(org), gateway.health()]);
      return { facts, service };
    },
    history: (org, page) => repo.history(org, page),
    async chat(org, input) {
      const facts = await repo.snapshot(org);
      const response = await gateway.command({
        kind: 'CHAT',
        mode: input.mode,
        question: input.question,
        facts,
      });
      return { ...response, capturedAt: facts.capturedAt };
    },
    async run(org, actor, agent) {
      const facts = await repo.snapshot(org),
        startedAt = new Date();
      let output, error;
      try {
        output = await gateway.command({ kind: 'AGENT', mode: 'LOCAL', agent, facts });
      } catch (e) {
        error = e instanceof AuthError ? e.code : 'AI_SERVICE_UNAVAILABLE';
      }
      return repo.record(org, actor, agent, {
        startedAt,
        output,
        error,
        input: { module: 'fleetmind-command-v1', capturedAt: facts.capturedAt },
      });
    },
  };
}
