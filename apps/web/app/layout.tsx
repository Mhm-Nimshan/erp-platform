import type { Metadata, Viewport } from 'next';
import { ToastProvider } from '@/components/ui/toast';
import { QueryProvider } from '@/lib/session';
import { themeInitScript } from '@/lib/theme';
import './globals.css';

export const metadata: Metadata = { title: { default: 'ERP Platform', template: '%s | ERP Platform' } };
export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="min-h-screen bg-background text-foreground antialiased">
        <QueryProvider>
          <ToastProvider>{children}</ToastProvider>
        </QueryProvider>
      </body>
    </html>
  );
}
