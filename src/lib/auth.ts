import { NextAuthOptions } from 'next-auth';
import EmailProvider from 'next-auth/providers/email';
import { PrismaAdapter } from '@next-auth/prisma-adapter';
import prisma from './db';

export const authOptions: NextAuthOptions = {
  adapter: PrismaAdapter(prisma),
  session: { strategy: 'database' }, // we hebben Session model, dus prima
  providers: [
    EmailProvider({
      server: {
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT || '587'),
        auth: {
          user: process.env.SMTP_USER,
          pass: process.env.SMTP_PASS,
        },
      },
      from: process.env.EMAIL_FROM,
    }),
  ],
  callbacks: {
    // Stop relyen op alleen default session; vul role/companyId in
    async session({ session }) {
      if (session.user?.email) {
        const u = await prisma.user.findUnique({
          where: { email: session.user.email },
          select: { id: true, role: true, companyId: true, name: true, email: true },
        });
        if (u) {
          (session.user as any).id = u.id;
          (session.user as any).role = u.role;
          (session.user as any).companyId = u.companyId;
        }
      }
      return session;
    },
  },
};
