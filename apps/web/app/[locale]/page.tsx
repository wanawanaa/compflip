import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Theme } from './theme';

// Resolve SITE_URL at request time so a promoted image can move between domains.
export const dynamic = 'force-dynamic';

type PageProps = { params: Promise<{ locale: string }> };

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { locale } = await params;
  if (locale !== 'ru' && locale !== 'en') notFound();
  const base = process.env.SITE_URL || 'http://localhost:3000';
  const description = locale === 'ru' ? 'Сравнение компьютерного оборудования' : 'Compare computer hardware';
  return {
    title: 'CompFlip',
    description,
    alternates: {
      canonical: new URL(`/${locale}`, base).toString(),
      languages: { ru: new URL('/ru', base).toString(), en: new URL('/en', base).toString() },
    },
  };
}

export default async function Page({ params }: PageProps) {
  const { locale } = await params;
  if (locale !== 'ru' && locale !== 'en') notFound();
  const ru = locale === 'ru';
  const cards = ru
    ? [
        { title: 'Видеокарты', description: 'Каталог и будущие сравнения GPU.', path: 'gpu' },
        { title: 'Процессоры', description: 'Каталог и будущие сравнения CPU.', path: 'cpu' },
        { title: 'Игры и FPS', description: 'Результаты тестов с указанием условий.' },
      ]
    : [
        { title: 'Graphics cards', description: 'GPU catalog and future comparisons.', path: 'gpu' },
        { title: 'Processors', description: 'CPU catalog and future comparisons.', path: 'cpu' },
        { title: 'Games and FPS', description: 'Benchmark results with test conditions.' },
      ];
  return (
    <div className="wrap">
      <header><Link className="brand" href={`/${locale}`}>Comp<span>Flip</span></Link><nav aria-label={ru ? 'Настройки сайта' : 'Site settings'}><Link href={ru ? '/en' : '/ru'} hrefLang={ru ? 'en' : 'ru'} lang={ru ? 'en' : 'ru'} aria-label={ru ? 'Switch to English' : 'Переключить на русский'}>{ru ? 'EN' : 'RU'}</Link><Theme label={ru ? 'Переключить тему' : 'Toggle theme'} /></nav></header>
      <main id="main">
        <section className="hero"><div className="eyebrow">{ru ? 'Понятно о производительности' : 'Performance, made clear'}</div><h1>{ru ? 'Выбирайте железо с уверенностью.' : 'Choose your hardware with confidence.'}</h1><p>{ru ? 'CompFlip поможет сравнивать процессоры и видеокарты, изучать характеристики и оценивать игровую производительность.' : 'CompFlip will help you compare processors and graphics cards, explore specifications, and understand gaming performance.'}</p></section>
        <div className="grid">{cards.map(({ title, description, path }) => path ? <Link className="card card-link" href={`/${locale}/${path}`} key={title}><h2>{title}</h2><p>{description}</p><small>{ru ? 'Открыть каталог →' : 'Browse catalog →'}</small></Link> : <article className="card" key={title}><h2>{title}</h2><p>{description}</p><small>{ru ? 'Скоро' : 'Coming soon'}</small></article>)}</div>
      </main>
      <footer>CompFlip · {ru ? 'Основа проекта' : 'Project foundation'}</footer>
    </div>
  );
}
