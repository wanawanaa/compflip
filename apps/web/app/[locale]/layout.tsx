import type { ReactNode } from 'react';
import { notFound } from 'next/navigation';
import '../globals.css';

export default async function LocaleLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (locale !== 'ru' && locale !== 'en') notFound();
  return (
    <html lang={locale} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: `try{const t=localStorage.getItem('theme');if(t==='light'||t==='dark')document.documentElement.dataset.theme=t}catch{}` }} /></head>
      <body>{children}</body>
    </html>
  );
}
