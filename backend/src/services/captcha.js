import { randomInt, randomUUID } from 'node:crypto';
import { AuthError } from '../utils/authError.js';

const challenges = new Map();

export function createCaptcha(purpose) {
  const now = Date.now();
  for (const [key, item] of challenges) {
    if (item.expires <= now) challenges.delete(key);
  }
  if (challenges.size >= 100) challenges.delete(challenges.keys().next().value);
  const id = randomUUID();
  const left = randomInt(2, 10);
  const right = randomInt(2, 10);
  challenges.set(id, { purpose, answer: String(left + right), expires: now + 5 * 60_000 });
  return { id, question: left + ' + ' + right };
}

export function consumeCaptcha(purpose, id, answer) {
  const challenge = challenges.get(id);
  challenges.delete(id);
  if (
    !challenge ||
    challenge.purpose !== purpose ||
    challenge.expires <= Date.now() ||
    challenge.answer !== answer
  ) {
    throw new AuthError(
      400,
      'Incorrect or expired CAPTCHA. Solve the new question.',
      'INVALID_CAPTCHA',
    );
  }
}
