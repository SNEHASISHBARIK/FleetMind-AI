import { useSyncExternalStore } from 'react';
import { authSession } from '../services/authSession.js';

export function useFleetMindAuth() {
  return useSyncExternalStore(authSession.subscribe, authSession.getSnapshot, authSession.getSnapshot);
}
