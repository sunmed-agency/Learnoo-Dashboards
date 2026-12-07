/** Locales from `messages/*.json` (used for student routes). */
export const APP_LOCALES = ['en', 'ar'] as const;

export type AppLocale = (typeof APP_LOCALES)[number];

/** The platform opens in Arabic until the user picks another language. */
export const DEFAULT_LOCALE: AppLocale = 'ar';
