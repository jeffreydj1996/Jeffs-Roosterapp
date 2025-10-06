import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import prisma from '@/lib/db';
import Link from 'next/link';

export default async function SettingsPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user?.email) {
    return <p className="p-4">Je bent niet ingelogd.</p>;
  }

  const user = await prisma.user.findUnique({
    where: { email: session.user.email },
    select: { id: true, role: true, companyId: true, company: { select: { name: true } } },
  });

  if (!user) {
    return <p className="p-4">Geen gebruikersprofiel gevonden.</p>;
  }

  if (!['OWNER', 'ADMIN'].includes(user.role)) {
    return <p className="p-4">Onvoldoende rechten. Neem contact op met een beheerder.</p>;
  }

  return (
    <main className="p-6 space-y-6">
      <h1 className="text-xl font-semibold">Instellingen — {user.company?.name ?? 'Bedrijf'}</h1>

      <div className="grid gap-4">
        <Link href="/settings/roles" className="underline">Rollen & regels</Link>
        <Link href="/settings/theme" className="underline">Vormgeving & logo</Link>
        {/* Voeg hier meer secties toe als je ze hebt */}
      </div>
    </main>
  );
}
