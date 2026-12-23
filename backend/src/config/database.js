import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../generated/prisma/client.ts';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error('DATABASE_URL is required in backend/.env');
}

const adapter = new PrismaPg({ connectionString });
export const prisma = new PrismaClient({ adapter });

export async function checkDatabase() {
  await prisma.$queryRaw`SELECT 1`;
  return true;
}

export async function disconnectDatabase() {
  await prisma.$disconnect();
}

export default prisma;
