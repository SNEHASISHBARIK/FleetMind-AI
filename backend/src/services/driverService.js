import prisma from '../config/database.js';
import { createDriverService } from './driverServiceCore.js';
export const drivers = createDriverService(prisma);
