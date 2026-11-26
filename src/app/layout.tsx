import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Tes Masuk SMP & SMA Islam Mumtaz",
  description:
    "Aplikasi Computer-Based Test (CBT) seleksi penerimaan peserta didik baru SMP & SMA Islam Mumtaz.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id">
      <body className="min-h-screen bg-slate-50 text-slate-900 antialiased font-sans">
        {children}
      </body>
    </html>
  );
}
