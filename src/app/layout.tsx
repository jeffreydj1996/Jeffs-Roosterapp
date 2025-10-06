import "./globals.css";
import type { ReactNode } from "react";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import Providers from "./providers";

export default async function RootLayout({ children }: { children: ReactNode }) {
  const session = await getServerSession(authOptions);

  return (
    <html lang="nl">
      <body className="min-h-screen bg-primary text-text">
        <Providers session={session}>{children}</Providers>
        <footer className="mt-10 border-t border-border p-4 text-center text-sm">
          © Jeff’s Roosterapp — Roostertool {process.env.NEXT_PUBLIC_COMPANY_NAME || "Bedrijf"}
        </footer>
      </body>
    </html>
  );
}
