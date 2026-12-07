'use client';

import { useEffect } from 'react';

/**
 * Shown when a page throws in the browser, instead of Next's bare
 * "This page couldn't load". Reload brings the student back to the same page
 * (the watch page resumes from where they stopped).
 */
export default function PageCrash({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    console.error('[Learnoo] page crashed', error);
  }, [error]);

  const ar = typeof document === 'undefined' || document.documentElement.lang !== 'en';
  const t = ar
    ? {
        title: 'حصلت مشكلة في عرض الصفحة',
        body: 'متقلقش، مفيش حاجة ضاعت. اضغط "إعادة تحميل" وهترجع لنفس المكان.',
        reload: 'إعادة تحميل',
        home: 'الرئيسية',
      }
    : {
        title: 'Something went wrong showing this page',
        body: 'Nothing was lost. Press "Reload" to get back to the same place.',
        reload: 'Reload',
        home: 'Home',
      };

  return (
    <div
      dir={ar ? 'rtl' : 'ltr'}
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        background: 'linear-gradient(135deg, #0A1033 0%, #1A2BB8 55%, #2D46E8 100%)',
        fontFamily: 'var(--font-cairo), "Segoe UI", Tahoma, Arial, sans-serif',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 420,
          background: '#fff',
          borderRadius: 20,
          padding: '32px 28px',
          textAlign: 'center',
          boxShadow: '0 20px 50px rgba(10,16,51,.35)',
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- must render even when the app itself failed */}
        <img src="/Logo.jpeg" alt="Learnoo" width={72} height={72} style={{ borderRadius: 18, margin: '0 auto 16px', display: 'block' }} />
        <h1 style={{ fontSize: 20, fontWeight: 800, color: '#0A1033', margin: '0 0 8px' }}>{t.title}</h1>
        <p style={{ fontSize: 15, color: '#4B5563', margin: '0 0 24px', lineHeight: 1.7 }}>{t.body}</p>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{ background: '#2137D6', color: '#fff', border: 0, borderRadius: 12, padding: '11px 26px', fontSize: 15, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}
          >
            {t.reload}
          </button>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a full load, the client router may be the broken part */}
          <a
            href="/"
            style={{ background: '#EEF2FF', color: '#2137D6', borderRadius: 12, padding: '11px 22px', fontSize: 15, fontWeight: 700, textDecoration: 'none' }}
          >
            {t.home}
          </a>
        </div>
      </div>
    </div>
  );
}
