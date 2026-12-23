import prisma from '../config/database.js';
import { createRouteService } from './routeServiceCore.js';
export const routes = createRouteService(prisma);
