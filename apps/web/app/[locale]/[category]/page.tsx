import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getDevices } from '@/lib/catalog';
import { Theme } from '../theme';

export const dynamic = 'force-dynamic';

type RouteParams = { locale: string; category: string };
type PageProps = {
  params: Promise<RouteParams>;
  searchParams: Promise<{ page?: string | string[] }>;
};

function routeInfo({ locale, category }: RouteParams) {
  if ((locale !== 'ru' && locale !== 'en') || (category !== 'gpu' && category !== 'cpu')) notFound();
  const ru = locale === 'ru';
  const title = category === 'gpu' ? (ru ? 'Видеокарты' : 'Graphics cards') : (ru ? 'Процессоры' : 'Processors');
  return { ru, title, kind: category === 'gpu' ? 'GPU' as const : 'CPU' as const };
}

function parsePage(rawPage: string | string[] | undefined) {
  const parsedPage = typeof rawPage === 'string' && /^[1-9]\d*$/.test(rawPage) ? Number(rawPage) : 1;
  // Match the catalogue API's supported page range.
  return Number.isSafeInteger(parsedPage) && parsedPage <= 10000 ? parsedPage : 1;
}

export async function generateMetadata({ params, searchParams }: PageProps): Promise<Metadata> {
  const { locale, category } = await params;
  const { title } = routeInfo({ locale, category });
  const base = process.env.SITE_URL || 'http://localhost:3000';
  const page = parsePage((await searchParams).page);
  const suffix = page > 1 ? `?page=${page}` : '';
  return {
    title: `${title} | CompFlip`,
    alternates: {
      canonical: new URL(`/${locale}/${category}${suffix}`, base).toString(),
      languages: {
        ru: new URL(`/ru/${category}${suffix}`, base).toString(),
        en: new URL(`/en/${category}${suffix}`, base).toString(),
      },
    },
  };
}

export default async function CategoryPage({ params, searchParams }: PageProps) {
  const { locale, category } = await params;
  const { ru, title, kind } = routeInfo({ locale, category });
  const { page: rawPage } = await searchParams;
  const page = parsePage(rawPage);
  const result = await getDevices(kind, page);
  const path = `/${locale}/${category}`;
  const pageUrl = (p: number) => p === 1 ? path : `${path}?page=${p}`;
  return (
    <div className="wrap">
      <header>
        <Link className="brand" href={`/${locale}`}>Comp<span>Flip</span></Link>
        <nav aria-label={ru ? 'Настройки сайта' : 'Site settings'}>
          <Link href={`/${ru ? 'en' : 'ru'}/${category}`} hrefLang={ru ? 'en' : 'ru'} lang={ru ? 'en' : 'ru'} aria-label={ru ? 'Switch to English' : 'Переключить на русский'}>{ru ? 'EN' : 'RU'}</Link>
          <Theme label={ru ? 'Переключить тему' : 'Toggle theme'} />
        </nav>
      </header>
      <main id="main" className="catalog">
        <Link href={`/${locale}`} className="back-link">← {ru ? 'На главную' : 'Home'}</Link>
        <h1>{title}</h1>
        <p>{ru ? 'Модели с проверенными источниками. Сравнение характеристик находится в разработке.' : 'Models with verified sources. Specification comparison is in development.'}</p>
        {result.status === 'unavailable' ? (
          <div className="card catalog-message" role="status"><h2>{ru ? 'Каталог временно недоступен' : 'Catalog temporarily unavailable'}</h2><p>{ru ? 'Не удалось получить данные. Попробуйте позже.' : 'Could not retrieve data. Please try again later.'}</p></div>
        ) : result.total === 0 ? (
          <div className="card catalog-message"><h2>{ru ? 'Пока нет опубликованных моделей' : 'No published models yet'}</h2><p>{ru ? 'Мы добавим устройства после проверки данных и источников.' : 'Devices will appear after their data and sources are verified.'}</p></div>
        ) : (
          <>
            {result.items.length === 0 ? <p>{ru ? 'На этой странице нет моделей.' : 'There are no models on this page.'}</p> : (
              <ul className="device-list">{result.items.map((device) => (
                <li className="card" key={device.id}>
                  <h2>{device.name}</h2><p>{device.manufacturer}</p>
                  <p>{ru ? 'Источники информации:' : 'Information sources:'}</p>
                  <ul>{device.sources.map((source) => (
                    <li key={source.id}>
                      <a href={source.url}>{new URL(source.url).hostname}</a>
                      {' · '}{ru ? 'получено' : 'retrieved'}{' '}
                      <time dateTime={source.retrievedAt}>{new Intl.DateTimeFormat(ru ? 'ru-RU' : 'en-US', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(source.retrievedAt))}</time>
                    </li>
                  ))}</ul>
                </li>
              ))}</ul>
            )}
            <nav className="pagination" aria-label={ru ? 'Страницы каталога' : 'Catalog pages'}>
              {page > 2 && <Link href={path}>{ru ? 'Первая страница' : 'First page'}</Link>}
              {page > 1 && <Link href={pageUrl(page - 1)}>{ru ? '← Назад' : '← Previous'}</Link>}
              <span>{ru ? `Страница ${page}` : `Page ${page}`}</span>
              {page < 10000 && page * result.limit < result.total && <Link href={pageUrl(page + 1)}>{ru ? 'Вперёд →' : 'Next →'}</Link>}
            </nav>
          </>
        )}
      </main>
      <footer>CompFlip · {ru ? 'Основа проекта' : 'Project foundation'}</footer>
    </div>
  );
}
