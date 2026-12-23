import { authSession } from './authSession.js';
import { createDashboardApi } from './dashboardApiCore.mjs';
export const dashboardApi = createDashboardApi((path) => authSession.authorizedRequest(path));
