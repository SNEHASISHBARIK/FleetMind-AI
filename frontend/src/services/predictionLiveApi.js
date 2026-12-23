import { authSession } from './authSession.js';
const base = '/prediction-analysis';
export const options = () => authSession.authorizedRequest(base + '/options');
export const history = (page) => authSession.authorizedRequest(base + '/history?page=' + page);
export const run = (body) => authSession.authorizedRequest(base + '/runs', { method: 'POST', body });
