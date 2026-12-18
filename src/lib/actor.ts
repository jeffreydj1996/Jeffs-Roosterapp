import { getServerSession } from "next-auth";
import { authOptions } from "./auth";
import prisma from "./db";
export async function currentActor() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) return null;
  const actor = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: {
      id: true,
      companyId: true,
      role: true,
      active: true,
      name: true,
      email: true,
    },
  });
  return actor?.active ? actor : null;
}
