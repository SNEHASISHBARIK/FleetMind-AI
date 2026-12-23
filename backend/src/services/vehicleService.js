import prisma from '../config/database.js';
import { createVehicleService } from './vehicleServiceCore.js';

export const vehicles = createVehicleService(prisma);
