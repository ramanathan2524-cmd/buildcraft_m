import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'BuildCraft Admin',
  description: 'Build smarter. Deliver better.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
