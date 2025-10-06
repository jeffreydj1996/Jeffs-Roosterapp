import { PrismaClient } from '@prisma/client';

// Create a singleton Prisma client in development to avoid
// exhausting connections when hot reloading.
let prisma: PrismaClient;

declare global {
  // Allow global prisma to be re-used across modules
  // eslint-disable-next-line no-var
  var _prisma: PrismaClient | undefined;
}

if (process.env.NODE_ENV === 'production') {
  prisma = new PrismaClient();
} else {
  if (!global._prisma) {
    global._prisma = new PrismaClient();
  }
  prisma = global._prisma;
}

export default prisma;