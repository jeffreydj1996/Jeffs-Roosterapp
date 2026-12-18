import type { Adapter, AdapterUser, AdapterSession } from "next-auth/adapters";
import type { PrismaClient, User, Session } from "@prisma/client";
import { Prisma } from "@prisma/client";
const asUser = (u: User): AdapterUser => ({
  id: String(u.id),
  email: u.email,
  name: u.name,
  emailVerified: u.emailVerified,
  image: null,
});
const asSession = (s: Session): AdapterSession => ({
  sessionToken: s.sessionToken,
  userId: String(s.userId),
  expires: s.expires,
});
function intId(s: string) {
  const id = Number(s);
  if (!/^\d+$/.test(s) || !Number.isSafeInteger(id) || id < 1)
    throw new Error("Invalid user identifier");
  return id;
}
// Deliberately only supports invited email users. Preserve legacy integer DB identifiers.
export function invitedEmailAdapter(db: PrismaClient): Adapter {
  return {
    async createUser() {
      throw new Error("Self-registration is disabled");
    },
    async getUser(id) {
      const u = await db.user.findUnique({ where: { id: intId(id) } });
      return u?.active ? asUser(u) : null;
    },
    async getUserByEmail(email) {
      const u = await db.user.findUnique({ where: { email } });
      return u?.active ? asUser(u) : null;
    },
    async getUserByAccount() {
      return null;
    },
    async updateUser({ id, emailVerified, name }) {
      const u = await db.user.update({
        where: { id: intId(id) },
        data: { emailVerified, name },
      });
      if (!u.active) throw new Error("Inactive account");
      return asUser(u);
    },
    async createSession(s) {
      const id = intId(s.userId);
      const u = await db.user.findUnique({ where: { id } });
      if (!u?.active) throw new Error("Inactive account");
      return asSession(await db.session.create({ data: { ...s, userId: id } }));
    },
    async getSessionAndUser(sessionToken) {
      const s = await db.session.findUnique({
        where: { sessionToken },
        include: { user: true },
      });
      return s?.user.active
        ? { session: asSession(s), user: asUser(s.user) }
        : null;
    },
    async updateSession(s) {
      const found = await db.session.findUnique({
        where: { sessionToken: s.sessionToken },
        include: { user: true },
      });
      if (!found?.user.active) return null;
      return asSession(
        await db.session.update({
          where: { sessionToken: s.sessionToken },
          data: { expires: s.expires },
        }),
      );
    },
    async deleteSession(sessionToken) {
      await db.session.deleteMany({ where: { sessionToken } });
    },
    async createVerificationToken(data) {
      return db.verificationToken.create({ data });
    },
    async useVerificationToken(identifier_token) {
      try {
        return await db.verificationToken.delete({
          where: { identifier_token },
        });
      } catch (e) {
        if (
          e instanceof Prisma.PrismaClientKnownRequestError &&
          e.code === "P2025"
        )
          return null;
        throw e;
      }
    },
    async linkAccount() {
      throw new Error("OAuth is not configured");
    },
  };
}
export function normalizeEmail(email: string) {
  const normalized = email.trim().toLowerCase();
  // Single conventional ASCII mailbox only; do not allow lists, comments or Unicode confusables.
  if (
    normalized.length > 254 ||
    !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/.test(
      normalized,
    ) ||
    normalized.includes("..")
  )
    throw new Error("Invalid email");
  return normalized;
}
