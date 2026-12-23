import { createContext, useContext } from 'react';
export const NotificationContext = createContext(null);
export function useNotificationRuntime() {
  return useContext(NotificationContext);
}
