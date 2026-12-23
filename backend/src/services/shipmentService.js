import prisma from '../config/database.js';
import { createShipmentService } from './shipmentServiceCore.js';
export const shipments = createShipmentService(prisma);
