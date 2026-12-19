/**
 * Supervisors (مشرفين) are admin accounts the owner limits to some
 * permissions. The backend refuses anything outside them; this file only
 * decides what the dashboard shows. Keys match app/Support/Permissions.php.
 */

export type PermissionKey =
  | 'dashboard.view' | 'finance.view'
  | 'structure.view' | 'structure.create' | 'structure.edit' | 'structure.hide' | 'structure.delete'
  | 'content.create' | 'content.edit' | 'content.delete' | 'content.approve'
  | 'lessons.video_pdf' | 'lessons.video' | 'lessons.pdf'
  | 'views.view' | 'views.adjust'
  | 'exams.view' | 'exams.create' | 'exams.edit' | 'exams.delete' | 'exams.results' | 'exams.grade'
  | 'live.view' | 'live.create' | 'live.edit' | 'live.delete'
  | 'notes.view' | 'notes.create' | 'notes.edit' | 'notes.delete'
  | 'library.view' | 'library.create' | 'library.edit' | 'library.delete'
  | 'schedules.view' | 'schedules.upload' | 'schedules.delete'
  | 'students.view' | 'students.notes' | 'students.create' | 'students.edit' | 'students.delete' | 'students.deactivate' | 'students.archive' | 'students.support_login'
  | 'devices.view' | 'devices.approve' | 'devices.cancel' | 'devices.reset'
  | 'codes.view' | 'codes.create' | 'codes.edit' | 'codes.delete' | 'activation.sheet'
  | 'preactivations.view' | 'preactivations.delete'
  | 'subscriptions.view' | 'subscriptions.update' | 'subscriptions.delete'
  | 'community.view' | 'community.create' | 'community.edit' | 'community.delete'
  | 'discussions.view' | 'discussions.reply' | 'discussions.edit' | 'discussions.delete'
  | 'notifications.send'
  | 'support.view' | 'support.reply' | 'support.update' | 'support.delete'
  | 'downloads.view'
  | 'instructors.view' | 'instructors.create' | 'instructors.edit' | 'instructors.delete'
  | 'app_updates.manage'
  | 'app_settings.manage'
  | 'settings.branding' | 'settings.general' | 'settings.legal' | 'settings.watermark' | 'settings.features'
  | 'supervisors.manage';

type UserLike = { attributes?: { permissions?: string[] | null; role?: string } } | null | undefined;

/**
 * Every admin works from a permission list (no "full admins" any more; one without a list may
 * do nothing). Null for the owner and every other role: they are not limited here.
 */
export function supervisorPermissions(user: UserLike): string[] | null {
  if (user?.attributes?.role !== 'Admin') return null;
  const permissions = user?.attributes?.permissions;
  return Array.isArray(permissions) ? permissions : [];
}

export function isSupervisor(user: UserLike): boolean {
  return supervisorPermissions(user) !== null;
}

/** True when the user may use this permission (always true for non-supervisors). `a|b` means either. */
export function can(user: UserLike, key: string): boolean {
  const granted = supervisorPermissions(user);
  if (granted === null) return true;
  return key.split('|').some((k) => granted.includes(k));
}

/** The lesson upload choices (as in "add lesson"). */
export type LessonKind = 'video-pdf' | 'video' | 'pdf';
const LESSON_KINDS: [LessonKind, string][] = [['video-pdf', 'lessons.video_pdf'], ['video', 'lessons.video'], ['pdf', 'lessons.pdf']];

/** The lesson kinds this account may upload: all three unless a supervisor was given fewer (the server checks the same). */
export function lessonKinds(user: UserLike): LessonKind[] {
  return LESSON_KINDS.filter(([, key]) => can(user, key)).map(([kind]) => kind);
}

/** Which permission opens each dashboard page (first matching prefix wins). */
export const PAGE_PERMISSIONS: [prefix: string, permission: string][] = [
  ['/dashboard', 'dashboard.view'],
  ['/reports/finance', 'finance.view'],
  ['/reports/views', 'views.view'],
  ['/departments', 'structure.view'],
  ['/universities', 'structure.view'], ['/faculties', 'structure.view'], ['/centers', 'structure.view'], ['/levels', 'structure.view'],
  ['/courses', 'structure.view'], ['/lectures', 'structure.view'], ['/chapters', 'structure.view'], ['/content-manager', 'structure.view'],
  ['/exams/create', 'exams.create'],
  ['/exams', 'exams.view'],
  ['/question-bank', 'exams.view'],
  ['/live-sessions', 'live.view'],
  ['/notes-summaries', 'notes.view'],
  ['/electronic-library', 'library.view'],
  ['/schedules', 'schedules.view'],
  ['/instructors/add', 'instructors.create'],
  ['/instructors', 'instructors.view'],
  ['/students/add', 'students.create'],
  ['/students', 'students.view'],
  ['/guardians', 'students.view'],
  ['/device-requests', 'devices.view'],
  ['/offline-downloads', 'content.delete'],
  ['/activation', 'codes.view'], // codes only; sheet activation is in the academic plan
  ['/pre-activations', 'preactivations.view'],
  ['/subscription-requests', 'subscriptions.view'],
  ['/community', 'community.view'],
  ['/discussions', 'discussions.view'],
  ['/notifications', 'notifications.send'],
  ['/issues', 'support.view'],
  ['/downloads', 'downloads.view'],
  // Only supervisors given it (the page itself limits them to their own permissions).
  ['/supervisors', 'supervisors.manage'],
  ['/ota-upload', 'app_updates.manage'],
  // Platform settings: each page by its own permission; the rest of /settings is the owner's.
  ['/settings/profile', ''],
  // The mobile app's settings: the owner's, or a supervisor given this one permission (nothing else implies it).
  ['/settings/app-config', 'app_settings.manage'],
  ['/settings/branding', 'settings.branding'],
  ['/settings/general', 'settings.general'],
  ['/settings/terms', 'settings.legal'],
  ['/settings/watermark', 'settings.watermark'],
  ['/settings/features', 'settings.features'],
  ['/feature-control', 'settings.features'],
];

/** Pages a supervisor can never open (owner / full-admin tools). */
const NEVER_FOR_SUPERVISORS = ['/settings', '/feature-control', '/supervisors'];

export function canOpenPage(user: UserLike, pathname: string): boolean {
  if (!isSupervisor(user)) return true;
  // The settings list itself (it shows only the settings this account was given).
  if (pathname === '/settings') return true;
  // A teacher's edit page needs instructors.edit (instructors.view only lists them).
  if (/^\/instructors\/[^/]+\/edit(\/|$)/.test(pathname)) return can(user, 'instructors.edit');
  const match = PAGE_PERMISSIONS.find(([prefix]) => pathname === prefix || pathname.startsWith(`${prefix}/`));
  if (match) return match[1] === '' || can(user, match[1]);
  return !NEVER_FOR_SUPERVISORS.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

/** Where staff land when a page is not theirs: the owner's dashboard, else the first page they can open. */
export function supervisorHome(user: UserLike): string {
  if (user?.attributes?.role === 'Super Admin') return '/dashboard';
  const first = PAGE_PERMISSIONS.find(([prefix, permission]) => permission !== '' && can(user, permission) && canOpenPage(user, prefix) && prefix !== '/universities');
  return first?.[0] ?? '/settings/profile';
}

/** Which permission section an academic-plan item belongs to. */
export function treeModule(type: string): 'structure' | 'content' | 'notes' {
  if (type === 'course' || type === 'lecture' || type === 'chapter') return 'content';
  if (type === 'note') return 'notes';
  return 'structure';
}

/** May this user add / edit / delete this kind of academic-plan item? (Owner and full admins: always.) */
export function canTree(user: UserLike, type: string, action: 'create' | 'edit' | 'delete'): boolean {
  return can(user, `${treeModule(type)}.${action}`);
}
