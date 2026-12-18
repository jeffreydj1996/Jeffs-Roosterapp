import type { NextAuthOptions } from "next-auth";
import EmailProvider from "next-auth/providers/email";
import prisma from "./db";
import { invitedEmailAdapter, normalizeEmail } from "./auth-adapter";
export const authOptions: NextAuthOptions = {
  adapter: invitedEmailAdapter(prisma),
  session: { strategy: "database", maxAge: 7 * 24 * 60 * 60 },
  pages: { signIn: "/login", error: "/login" },
  providers: [
    EmailProvider({
      server: {
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT || 587),
        secure: process.env.SMTP_PORT === "465",
        auth: process.env.SMTP_USER
          ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
          : undefined,
      },
      from: process.env.EMAIL_FROM,
      maxAge: 15 * 60,
      normalizeIdentifier: normalizeEmail,
    }),
  ],
  callbacks: {
    async signIn({ user }) {
      if (!user.email) return false;
      try {
        const u = await prisma.user.findUnique({
          where: { email: normalizeEmail(user.email) },
          select: { active: true },
        });
        return !!u?.active;
      } catch {
        return false;
      }
    },
    async session({ session, user }) {
      const u = await prisma.user.findUnique({
        where: { id: Number(user.id) },
        select: {
          active: true,
          role: true,
          companyId: true,
          name: true,
          email: true,
        },
      });
      if (u?.active) session.user = { name: u.name, email: u.email };
      else session.user = undefined;
      return session;
    },
  },
};
