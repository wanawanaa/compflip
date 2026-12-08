import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client';

const url = process.env.DATABASE_URL;
export const prisma = url ? new PrismaClient({ adapter: new PrismaPg({
  connectionString: url,
  connectionTimeoutMillis: 3000,
  query_timeout: 3000,
}) }) : undefined;
