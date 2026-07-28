import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'HTF VideoMaker — Crie vídeos com IA',
  description: 'Gere vídeos com IA (Seedance 2.0) a partir de texto, imagem e áudio.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
