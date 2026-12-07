import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import "./globals.css";
import Providers from "./providers";
import { Toaster } from "sonner";
import { Cairo } from "next/font/google";
import { fetchSystemFont, isDefaultSystemFont, systemFontStack, systemFontStylesheet } from "@/src/lib/system-font";

// Cairo is the default typeface of the whole system (Arabic + Latin); the owner can pick another one.
const cairo = Cairo({ subsets: ["arabic", "latin"], weight: ["300", "400", "500", "600", "700", "800", "900"], display: "swap", variable: "--font-cairo" });

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || "https://learnoo.app"),
  title: "Learnoo-Dashboard",
  description: "Learnoo-Dashboard",
  // Browser auto-translate rewrites the page's text behind React's back and
  // crashes it (seen on the watch page); the platform has its own Arabic.
  other: { google: "notranslate" },
  icons: {
    icon: [
      { url: "/icon?v=20261023", sizes: "512x512", type: "image/png" },
    ],
    apple: "/icon?v=20261023",
  },
  openGraph: {
    images: [
      {
        url: "/Logo.jpeg?v=20261023",
        width: 1097,
        height: 1078,
        alt: "Learnoo Logo",
      },
    ],
  },
  twitter: {
    images: ["/Logo.jpeg?v=20261023"],
  },
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const cookieStore = await cookies();
  const headerStore = await headers();
  const pathLocale = headerStore.get("x-learnoo-locale");
  const cookieLocale = cookieStore.get("locale")?.value;

  const locale =
    pathLocale === "ar" || pathLocale === "en"
      ? pathLocale
      : cookieLocale === "ar" || cookieLocale === "en"
        ? cookieLocale
        : "ar";

  const isRTL = locale === "ar";

  const messages =
    locale === "ar"
      ? (await import("../messages/ar.json")).default
      : (await import("../messages/en.json")).default;

  // The owner's font, from the first page (sign-in included) for everyone.
  const systemFont = await fetchSystemFont(process.env.NEXT_PUBLIC_API_URL || "https://api.learnoo.app");
  const customFont = isDefaultSystemFont(systemFont) ? null : systemFont;

  return (
    <html
      lang={locale}
      translate="no"
      dir={isRTL ? "rtl" : "ltr"}
      className={`geist-sans geist-mono ${cairo.variable}`}
      style={customFont ? ({ "--font-platform": systemFontStack(customFont) } as React.CSSProperties) : undefined}
    >
      {customFont && (
        <head>
          <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
          <link rel="stylesheet" href={systemFontStylesheet(customFont)} />
        </head>
      )}
      {/* Extensions (e.g. ColorZilla: cz-shortcut-listen) mutate <body> before hydration */}
      <body suppressHydrationWarning>
        <Providers
          messages={messages as unknown as Record<string, unknown>}
          locale={locale}
        >
        <Toaster />
          {children}
        </Providers>
      </body>
    </html>
  );
}
