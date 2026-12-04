/**
 * Supervisors (مشرفين) are admin accounts the owner limits to some
 * permissions. The backend refuses anything outside them; this file only
 * decides what the dashboard shows. Keys match app/Support/Permissions.php.
 */

export type PermissionKey =
  | 'dashboard.view' | 'finance.view'
  | 'structure.view' | 'structure.create' | 'structure.edit' | 'structure.delete'
  | 'content.create' | 'content.edit' | 'content.delete' | 'content.approve'
  | 'views.view' | 'views.adjust'
  | 'exams.view' | 'exams.create' | 'exams.edit' | 'exams.delete' | 'exams.results' | 'exams.grade'
  | 'live.view' | 'live.create' | 'live.edit' | 'live.delete'
  | 'notes.view' | 'notes.create' | 'notes.edit' | 'notes.delete'
  | 'library.view' | 'library.create' | 'library.edit' | 'library.delete'
  | 'schedules.view' | 'schedules.upload' | 'schedules.delete'
  | 'students.view' | 'students.notes' | 'students.create' | 'students.edit' | 'students.delete' | 'students.deactivate' | 'students.archive'
  | 'devices.view' | 'devices.approve' | 'devices.cancel' | 'devices.reset'
  | 'codes.view' | 'codes.create' | 'codes.edit' | 'codes.delete' | 'activation.sheet'
  | 'preactivations.view' | 'preactivations.delete'
  | 'subscriptions.view' | 'subscriptions.update' | 'subscriptions.delete'
  | 'community.view' | 'community.create' | 'community.edit' | 'community.delete'
  | 'discussions.view' | 'discussions.reply' | 'discussions.edit' | 'discussions.delete'
  | 'notifications.send'
  | 'support.view' | 'support.reply' | 'support.update' | 'support.delete'
  | 'downloads.view'
  | 'instructors.view' | 'instructors.create'
  | 'app_updates.manage'
  | 'supervisors.manage';

type UserLike = { attributes?: { permissions?: string[] | null; role?: string } } | null | undefined;

/** Null for owners, full admins and every other role: they are not limited here. */
export function supervisorPermissions(user: UserLike): string[] | null {
  const permissions = user?.attributes?.permissions;
  return user?.attributes?.role === 'Admin' && Array.isArray(permissions) ? permissions : null;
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

/** Which permission opens each dashboard page (first matching prefix wins). */
export const PAGE_PERMISSIONS: [prefix: string, permission: string][] = [
  ['/dashboard', 'dashboard.view'],
  ['/reports/finance', 'finance.view'],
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
  // Profile settings only; every other settings page is for full admins.
  ['/settings/profile', ''],
];

/** Pages a supervisor can never open (owner / full-admin tools). */
const NEVER_FOR_SUPERVISORS = ['/settings', '/feature-control', '/supervisors'];

/** The owner's pages: a full admin never opens them (a supervisor only when given the permission). */
const OWNER_PAGES = [
  '/dashboard', '/reports', '/activity', '/supervisors', '/ota-upload',
  '/settings/app-update', '/settings/landing-plans', '/settings/views', '/settings/backups', '/settings/permission-profiles',
];

const under = (pathname: string, prefix: string) => pathname === prefix || pathname.startsWith(`${prefix}/`);

export function canOpenPage(user: UserLike, pathname: string): boolean {
  const role = user?.attributes?.role;
  if (role === 'Admin' && !isSupervisor(user)) return !OWNER_PAGES.some((prefix) => under(pathname, prefix));
  if (!isSupervisor(user)) return true;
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
