import prisma from '../config/database.js';
import { currentIdentity } from './authService.js';
import { SIMULATE_ROLES } from '../validators/trackingValidator.js';
import { createTrackingService } from './trackingServiceCore.js';
let notify = () => {};
export const configureTrackingNotifier = (fn) => {
  notify = fn;
};
export const tracking = createTrackingService(prisma, {
  notify: (org) => notify(org),
  authorize: async (claims, org) => {
    if (!claims || claims.exp <= Date.now() / 1000 || claims.org !== org) return false;
    try {
      return SIMULATE_ROLES.includes((await currentIdentity(claims)).role);
    } catch {
      return false;
    }
  },
});
