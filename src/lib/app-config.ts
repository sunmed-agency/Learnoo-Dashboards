/** What the mobile app reads at start, served by `GET /v1/app-config` and saved by `PUT /v1/app-config`. */

export const HOME_SECTIONS = ['continue_watching', 'subjects', 'latest_posts', 'latest_exams', 'live_classes', 'notes', 'libraries'] as const;
export type HomeSection = (typeof HOME_SECTIONS)[number];

/** Course page tabs, in the platform's order; a hidden one is left out of the list sent. */
export const COURSE_TABS = ['lectures', 'exams', 'community', 'live', 'notes', 'library'] as const;
export type CourseTab = (typeof COURSE_TABS)[number];

/** Newer parts of the app that can be turned off without a store release. */
export const APP_FEATURES = ['social_links', 'lesson_tabs', 'exam_sections', 'countdown_tiles', 'background_downloads'] as const;
export type AppFeature = (typeof APP_FEATURES)[number];

/** The profile's "contact us" buttons; an empty link hides its button. */
export const CONTACT_LINKS = ['whatsapp', 'telegram', 'website', 'facebook'] as const;
export type ContactLink = (typeof CONTACT_LINKS)[number];
const LINK_PATTERN = /^https?:\/\/\S+$/i;
export const LINK_MAX = 500;

export const SPEED_OPTIONS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2] as const;
export const TEXT_LANGUAGES = ['ar', 'en'] as const;
export type TextLanguage = (typeof TEXT_LANGUAGES)[number];

export interface AppConfig {
  version?: number;
  maintenance: { enabled: boolean; message_ar: string | null; message_en: string | null };
  player: { heartbeat_seconds: number; speeds: number[]; sleep_timer_minutes: number[]; resume_min_seconds: number };
  protection: { capture_check_seconds: number; app_scan_seconds: number; watermark_move_seconds: number };
  auth: { otp_resend_seconds: number };
  home: { sections: string[] };
  limits?: Partial<Record<'continue_watching' | 'latest_exams' | 'latest_posts' | 'libraries' | 'live_classes' | 'notes', number>>;
  course?: { tabs: string[] };
  features?: Partial<Record<AppFeature, boolean>>;
  contact?: Partial<Record<ContactLink, string | null>>;
  texts: Record<TextLanguage, Record<string, string>>;
}

/** Whole-number settings: where they live in the config and the range the backend accepts. */
export const NUMBER_FIELDS = {
  'player.heartbeat_seconds': { min: 5, max: 60 },
  'player.resume_min_seconds': { min: 5, max: 300 },
  'protection.capture_check_seconds': { min: 1, max: 30 },
  'protection.app_scan_seconds': { min: 2, max: 60 },
  'protection.watermark_move_seconds': { min: 3, max: 120 },
  'auth.otp_resend_seconds': { min: 20, max: 600 },
  'limits.continue_watching': { min: 1, max: 30 },
  'limits.latest_exams': { min: 1, max: 20 },
  'limits.latest_posts': { min: 1, max: 20 },
  'limits.libraries': { min: 1, max: 30 },
  'limits.live_classes': { min: 1, max: 20 },
  'limits.notes': { min: 1, max: 30 },
} as const;
/** What the app shows when the server has no value yet. */
const NUMBER_DEFAULTS: Partial<Record<string, number>> = {
  'limits.continue_watching': 10, 'limits.latest_exams': 3, 'limits.latest_posts': 3, 'limits.libraries': 5, 'limits.live_classes': 3, 'limits.notes': 5,
};
export type NumberField = keyof typeof NUMBER_FIELDS;
export const NUMBER_FIELD_KEYS = Object.keys(NUMBER_FIELDS) as NumberField[];

export const MAINTENANCE_MESSAGE_MAX = 500;
export const SLEEP_TIMER_MAX_MINUTES = 720;
export const LIST_MAX = 20;
export const TEXT_MAX_LENGTH = 2000;
export const TEXTS_MAX = 300;
/** Same rule as the backend: `course.watch`. */
const TEXT_KEY_PATTERN = /^[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)*$/;

export interface TextRow {
  id: string;
  key: string;
  text: string;
}

/** The form: numbers stay as typed until saved, sections keep the hidden ones, texts are rows. */
export interface AppConfigForm {
  maintenance: { enabled: boolean; message_ar: string; message_en: string };
  numbers: Record<NumberField, string>;
  speeds: number[];
  sleepTimerMinutes: number[];
  sections: { name: HomeSection; visible: boolean }[];
  courseTabs: { name: CourseTab; visible: boolean }[];
  features: Record<AppFeature, boolean>;
  contact: Record<ContactLink, string>;
  texts: Record<TextLanguage, TextRow[]>;
}

let rowCounter = 0;
export function newTextRow(key = '', text = ''): TextRow {
  rowCounter += 1;
  return { id: `row-${rowCounter}`, key, text };
}

export function isValidTextKey(key: string): boolean {
  return TEXT_KEY_PATTERN.test(key);
}

function readNumber(config: AppConfig, field: NumberField): number {
  const [group, name] = field.split('.');
  const value = (config as unknown as Record<string, Record<string, unknown> | undefined>)[group]?.[name];
  return value === undefined || value === null ? Number(NUMBER_DEFAULTS[field]) : Number(value);
}

function isHomeSection(name: unknown): name is HomeSection {
  return typeof name === 'string' && (HOME_SECTIONS as readonly string[]).includes(name);
}

function isCourseTab(name: unknown): name is CourseTab {
  return typeof name === 'string' && (COURSE_TABS as readonly string[]).includes(name);
}

function textRows(map: unknown): TextRow[] {
  if (!map || typeof map !== 'object' || Array.isArray(map)) return [];
  return Object.entries(map as Record<string, unknown>).map(([key, text]) => newTextRow(key, String(text ?? '')));
}

export function appConfigToForm(config: AppConfig): AppConfigForm {
  const shown = (config.home?.sections ?? []).filter(isHomeSection);
  const visible = shown.length > 0 ? shown : [...HOME_SECTIONS];
  const numbers = Object.fromEntries(NUMBER_FIELD_KEYS.map((field) => {
    const value = readNumber(config, field);
    return [field, Number.isFinite(value) ? String(value) : ''];
  })) as Record<NumberField, string>;

  return {
    maintenance: {
      enabled: Boolean(config.maintenance?.enabled),
      message_ar: config.maintenance?.message_ar ?? '',
      message_en: config.maintenance?.message_en ?? '',
    },
    numbers,
    speeds: [...(config.player?.speeds ?? SPEED_OPTIONS)].map(Number).sort((a, b) => a - b),
    sleepTimerMinutes: [...(config.player?.sleep_timer_minutes ?? [])].map(Number).sort((a, b) => a - b),
    sections: [
      ...visible.map((name) => ({ name, visible: true })),
      ...HOME_SECTIONS.filter((name) => !visible.includes(name)).map((name) => ({ name, visible: false })),
    ],
    courseTabs: (() => {
      const shownTabs = (config.course?.tabs ?? []).filter(isCourseTab);
      const visibleTabs = shownTabs.length > 0 ? shownTabs : [...COURSE_TABS];
      return [
        ...visibleTabs.map((name) => ({ name, visible: true })),
        ...COURSE_TABS.filter((name) => !visibleTabs.includes(name)).map((name) => ({ name, visible: false })),
      ];
    })(),
    features: Object.fromEntries(APP_FEATURES.map((name) => [name, config.features?.[name] !== false])) as Record<AppFeature, boolean>,
    contact: Object.fromEntries(CONTACT_LINKS.map((name) => [name, config.contact?.[name] ?? ''])) as Record<ContactLink, string>,
    texts: { ar: textRows(config.texts?.ar), en: textRows(config.texts?.en) },
  };
}

export type AppConfigErrorCode =
  | 'numberRange'
  | 'sectionsEmpty'
  | 'tabsEmpty'
  | 'linkInvalid'
  | 'sleepTimerEmpty'
  | 'messageTooLong'
  | 'textKeyInvalid'
  | 'textKeyDuplicate'
  | 'textEmpty'
  | 'textTooLong'
  | 'textsTooMany';

/** A row the owner left completely empty is not sent and not a mistake. */
export function isBlankTextRow(row: TextRow): boolean {
  return row.key.trim() === '' && row.text.trim() === '';
}

/**
 * Problems the form can see before asking the server, by field:
 * a number field, `home.sections`, `maintenance.message_ar`, `texts.ar` or `texts.ar.<row id>`.
 */
export function appConfigFormErrors(form: AppConfigForm): Record<string, AppConfigErrorCode> {
  const errors: Record<string, AppConfigErrorCode> = {};

  for (const field of NUMBER_FIELD_KEYS) {
    const raw = form.numbers[field].trim();
    const value = Number(raw);
    const { min, max } = NUMBER_FIELDS[field];
    if (!/^\d+$/.test(raw) || value < min || value > max) errors[field] = 'numberRange';
  }
  if (!form.sections.some((section) => section.visible)) errors['home.sections'] = 'sectionsEmpty';
  if (!form.courseTabs.some((tab) => tab.visible)) errors['course.tabs'] = 'tabsEmpty';
  for (const name of CONTACT_LINKS) {
    const link = form.contact[name].trim();
    if (link !== '' && (link.length > LINK_MAX || !LINK_PATTERN.test(link))) errors[`contact.${name}`] = 'linkInvalid';
  }
  if (form.sleepTimerMinutes.length === 0) errors['player.sleep_timer_minutes'] = 'sleepTimerEmpty';
  for (const field of ['message_ar', 'message_en'] as const) {
    if (form.maintenance[field].trim().length > MAINTENANCE_MESSAGE_MAX) errors[`maintenance.${field}`] = 'messageTooLong';
  }

  for (const language of TEXT_LANGUAGES) {
    const rows = form.texts[language].filter((row) => !isBlankTextRow(row));
    if (rows.length > TEXTS_MAX) errors[`texts.${language}`] = 'textsTooMany';
    const seen = new Set<string>();
    for (const row of rows) {
      const key = row.key.trim();
      const at = `texts.${language}.${row.id}`;
      if (!isValidTextKey(key)) errors[at] = 'textKeyInvalid';
      else if (seen.has(key)) errors[at] = 'textKeyDuplicate';
      else if (row.text.trim() === '') errors[at] = 'textEmpty';
      else if (row.text.length > TEXT_MAX_LENGTH) errors[at] = 'textTooLong';
      seen.add(key);
    }
  }

  return errors;
}

export type AppConfigPayload = Omit<AppConfig, 'version'>;

/** The request body: every value the form holds (the backend keeps only what differs from its defaults). */
export function appConfigPayload(form: AppConfigForm): AppConfigPayload {
  const number = (field: NumberField) => Number(form.numbers[field].trim());
  const texts = (language: TextLanguage) => Object.fromEntries(
    form.texts[language].filter((row) => !isBlankTextRow(row)).map((row) => [row.key.trim(), row.text]),
  );

  return {
    maintenance: {
      enabled: form.maintenance.enabled,
      message_ar: form.maintenance.message_ar.trim() || null,
      message_en: form.maintenance.message_en.trim() || null,
    },
    player: {
      heartbeat_seconds: number('player.heartbeat_seconds'),
      speeds: [...new Set([...form.speeds, 1])].sort((a, b) => a - b),
      sleep_timer_minutes: [...new Set(form.sleepTimerMinutes)].sort((a, b) => a - b),
      resume_min_seconds: number('player.resume_min_seconds'),
    },
    protection: {
      capture_check_seconds: number('protection.capture_check_seconds'),
      app_scan_seconds: number('protection.app_scan_seconds'),
      watermark_move_seconds: number('protection.watermark_move_seconds'),
    },
    auth: { otp_resend_seconds: number('auth.otp_resend_seconds') },
    home: { sections: form.sections.filter((section) => section.visible).map((section) => section.name) },
    limits: {
      continue_watching: number('limits.continue_watching'),
      latest_exams: number('limits.latest_exams'),
      latest_posts: number('limits.latest_posts'),
      libraries: number('limits.libraries'),
      live_classes: number('limits.live_classes'),
      notes: number('limits.notes'),
    },
    course: { tabs: form.courseTabs.filter((tab) => tab.visible).map((tab) => tab.name) },
    features: { ...form.features },
    contact: Object.fromEntries(CONTACT_LINKS.map((name) => [name, form.contact[name].trim() || null])) as Record<ContactLink, string | null>,
    texts: { ar: texts('ar'), en: texts('en') },
  };
}

/** Messages of a 422 answer for one field and everything under it (`player.speeds` also takes `player.speeds.1`). */
export function serverErrorsFor(errors: Record<string, string[]> | null | undefined, field: string): string[] {
  if (!errors) return [];
  return Object.entries(errors)
    .filter(([key]) => key === field || key.startsWith(`${field}.`))
    .flatMap(([, messages]) => messages);
}
