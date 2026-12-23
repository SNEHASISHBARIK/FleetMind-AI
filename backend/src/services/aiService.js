import prisma from '../config/database.js';
import { aiGateway } from './aiGatewayService.js';
import { createAIService } from './aiServiceCore.js';
export const ai = createAIService(prisma, aiGateway);
