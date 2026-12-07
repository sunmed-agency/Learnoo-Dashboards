'use client';

import PageCrash from '@/components/PageCrash';

// Replaces the root layout when the layout itself fails, so it brings its own <html>.
export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  return (
    <html lang="ar" dir="rtl" translate="no">
      <body style={{ margin: 0 }}>
        <PageCrash error={error} />
      </body>
    </html>
  );
}
