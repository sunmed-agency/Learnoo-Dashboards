import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { getLocale, getTranslations } from 'next-intl/server';
import { API_BASE_URL } from '@/src/lib/api';
import { STORE_LINKS } from '@/src/lib/store-links';

export const metadata: Metadata = { title: 'Learnoo — App only' };

/**
 * "App only" (Settings → feature switches): students who sign in on the website,
 * or were already signed in there, land here and are asked to use the app.
 * Store links follow the ones the owner set in Settings → app update.
 */
async function storeLinks(): Promise<{ googlePlay: string; appGallery: string; appStore: string }> {
  try {
    const res = await fetch(`${API_BASE_URL}/v1/app-update`, { headers: { Accept: 'application/json' }, next: { revalidate: 300 } });
    const platforms = (await res.json())?.data?.platforms ?? {};
    const url = (value: unknown, fallback: string) => (typeof value === 'string' && value.startsWith('https://') ? value : fallback);
    return {
      googlePlay: url(platforms.android?.store_url, STORE_LINKS.googlePlay),
      appGallery: url(platforms.huawei?.store_url, STORE_LINKS.appGallery),
      appStore: url(platforms.ios?.store_url, STORE_LINKS.appStore),
    };
  } catch {
    return { ...STORE_LINKS };
  }
}

const BENEFITS = ['fast', 'offline', 'notify', 'focus'] as const;

const ICONS: Record<(typeof BENEFITS)[number], string> = {
  fast: 'M13 2 4 14h7l-1 8 9-12h-7l1-8Z',
  offline: 'M12 3v12m0 0-4-4m4 4 4-4M5 21h14',
  notify: 'M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9Zm4.3 13a1.9 1.9 0 0 0 3.4 0',
  focus: 'M12 3 4 7v6c0 4.4 3.4 7.6 8 8 4.6-.4 8-3.6 8-8V7l-8-4Zm-3 9 2 2 4-4',
};

export default async function AppOnlyPage() {
  const [locale, t, links] = await Promise.all([getLocale(), getTranslations('appOnly'), storeLinks()]);
  const ar = locale === 'ar';
  const stores = [
    { name: 'Google Play', href: links.googlePlay, src: `/images/store-badges/google-play-badge-${ar ? 'ar' : 'en'}.png`, width: 564, height: 168 },
    { name: 'App Store', href: links.appStore, src: '/images/store-badges/app-store-en.svg', width: 250, height: 83 },
    { name: 'Huawei AppGallery', href: links.appGallery, src: '/images/store-badges/appgallery-en.png', width: 3545, height: 1064 },
  ];

  return (
    <main dir={ar ? 'rtl' : 'ltr'} className="relative min-h-screen overflow-hidden bg-gradient-to-b from-[#EEF1FF] via-white to-white px-4 py-10 sm:py-16">
      <div aria-hidden className="pointer-events-none absolute -top-32 start-1/2 h-80 w-80 -translate-x-1/2 rounded-full bg-[#2137D6]/10 blur-3xl rtl:translate-x-1/2" />
      <div className="relative mx-auto flex max-w-xl flex-col items-center text-center">
        <Image src="/brand/learnoo-logo-blue.svg" alt="Learnoo" width={150} height={44} priority className="h-11 w-auto" />

        <div className="mt-8 grid h-20 w-20 place-items-center rounded-3xl bg-[#2137D6] text-white shadow-lg shadow-[#2137D6]/30">
          <svg viewBox="0 0 24 24" className="h-10 w-10" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <rect x="6" y="2" width="12" height="20" rx="3" />
            <path d="M12 7v6m0 0-2.5-2.5M12 13l2.5-2.5M10.5 18h3" />
          </svg>
        </div>

        <p className="mt-6 text-sm font-semibold text-[#2137D6]">{t('badge')}</p>
        <h1 className="mt-2 text-2xl font-extrabold text-gray-900 sm:text-3xl">{t('greeting')}</h1>
        <p className="mt-4 text-base leading-8 text-gray-700">{t('message')}</p>

        <section aria-label={t('downloadTitle')} className="mt-8 w-full rounded-3xl border border-gray-100 bg-white p-6 shadow-xl shadow-gray-200/60">
          <h2 className="text-lg font-bold text-gray-900">{t('downloadTitle')}</h2>
          <p className="mt-1 text-sm text-gray-500">{t('downloadHint')}</p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            {stores.map(({ name, href, src, width, height }) => (
              <a
                key={name}
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={t('storeLabel', { store: name })}
                className="flex h-14 w-44 items-center justify-center rounded-xl transition hover:scale-[1.03] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#2137D6]"
              >
                <Image src={src} alt={name} width={width} height={height} sizes="176px" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
              </a>
            ))}
          </div>
        </section>

        <ul className="mt-8 grid w-full gap-3 sm:grid-cols-2">
          {BENEFITS.map((key) => (
            <li key={key} className="flex items-start gap-3 rounded-2xl bg-white/80 p-4 text-start ring-1 ring-gray-100">
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[#EEF1FF] text-[#2137D6]">
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={ICONS[key]} /></svg>
              </span>
              <span>
                <span className="block text-sm font-bold text-gray-900">{t(`benefits.${key}.title`)}</span>
                <span className="mt-0.5 block text-xs leading-5 text-gray-500">{t(`benefits.${key}.text`)}</span>
              </span>
            </li>
          ))}
        </ul>

        <p className="mt-8 text-sm text-gray-500">{t('sameAccount')}</p>
        <Link href="/login" className="mt-3 text-sm font-semibold text-[#2137D6] hover:underline">{t('backToLogin')}</Link>
      </div>
    </main>
  );
}
