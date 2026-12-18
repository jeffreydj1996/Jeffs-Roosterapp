import { Prisma } from "@prisma/client";
import prisma from "./db";
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
// Serialize all week mutations on the company row, including adjacent-week roster runs.
// Row lock is obtained within the transaction before loading fresh week data.
export async function mutateCompany<T>(
  companyId: number,
  fn: (tx: Prisma.TransactionClient) => Promise<T>,
) {
  return prisma.$transaction(
    async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Company" WHERE id = ${companyId} FOR UPDATE`;
      return fn(tx);
    },
    {
      isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
      timeout: 30_000,
      maxWait: 10_000,
    },
  );
}
