import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import {
  getDashboardForRole,
  getLoginHref,
  getPostAuthHref,
  getRouteZone,
  getStudentProfileGateRedirect,
  normalizePathname,
  resolveProxyAuth,
  roleCanAccessZone,
  isSupportedRole,
} from '@/src/lib/auth-routes';

const AUTH_COOKIE_NAMES = ['token', 'user_role', 'user_data'] as const;

function getPathLocale(request: NextRequest) {
  const locale = request.nextUrl.pathname.split('/')[1];
  return locale === 'ar' || locale === 'en' ? locale : null;
}

function redirectTo(request: NextRequest, href: string) {
  const response = NextResponse.redirect(new URL(href, request.url));
  const locale = getPathLocale(request);
  if (locale) response.cookies.set('locale', locale, { maxAge: 31536000, path: '/' });
  return response;
}

function nextForRequest(request: NextRequest) {
  const locale = getPathLocale(request);
  if (!locale) {
    // The public landing page (/) opens in Arabic for visitors who never picked a language.
    if (normalizePathname(request.nextUrl.pathname) === '/' && !request.cookies.get('locale')?.value) {
      const headers = new Headers(request.headers);
      headers.set('x-learnoo-locale', 'ar');
      return NextResponse.next({ request: { headers } });
    }
    return NextResponse.next();
  }

  const headers = new Headers(request.headers);
  headers.set('x-learnoo-locale', locale);
  const response = NextResponse.next({ request: { headers } });
  response.cookies.set('locale', locale, { maxAge: 31536000, path: '/' });
  return response;
}

function clearSessionAndRedirectToLogin(request: NextRequest) {
  const response = redirectTo(request, '/login');
  for (const name of AUTH_COOKIE_NAMES) {
    response.cookies.delete(name);
  }
  return response;
}

// Until Dec 2026 the platform defaulted to English, so most students carry a
// `locale=en` cookie they never chose. Everyone is moved to Arabic once; this
// cookie marks that it happened, so a later pick of English is kept.
const ARABIC_FIRST_COOKIE = 'locale_ar_first';
const YEAR = 31536000;

function arabicFirstRedirect(request: NextRequest): NextResponse | null {
  if (request.cookies.get(ARABIC_FIRST_COOKIE)) return null;
  if (request.method !== 'GET' && request.method !== 'HEAD') return null;
  const pathLocale = getPathLocale(request);
  if (pathLocale !== 'en' && request.cookies.get('locale')?.value !== 'en') return null;

  const url = request.nextUrl.clone();
  if (pathLocale === 'en') url.pathname = `/ar${url.pathname.slice(3)}`;
  const response = NextResponse.redirect(url);
  response.cookies.set('locale', 'ar', { maxAge: YEAR, path: '/' });
  response.cookies.set(ARABIC_FIRST_COOKIE, '1', { maxAge: YEAR, path: '/' });
  return response;
}

export function proxy(request: NextRequest) {
  const redirect = arabicFirstRedirect(request);
  if (redirect) return redirect;
  const response = routeRequest(request);
  if (!request.cookies.get(ARABIC_FIRST_COOKIE)) {
    response.cookies.set(ARABIC_FIRST_COOKIE, '1', { maxAge: YEAR, path: '/' });
  }
  return response;
}

function routeRequest(request: NextRequest): NextResponse {
  const pathname = normalizePathname(request.nextUrl.pathname);
  // Public legal pages: open to everyone, signed in or not (Google's OAuth review reads them).
  // "App only": the page students are sent to when the website is closed to them.
  if (pathname === '/privacy' || pathname === '/terms' || pathname === '/app-only') {
    return nextForRequest(request);
  }
  const zone = getRouteZone(pathname);
  const auth = resolveProxyAuth(request);

  // --- Auth / marketing entry (login, register, home) ---
  if (zone === 'auth') {
    if (!auth.token) {
      return nextForRequest(request);
    }
    if (!auth.role || !isSupportedRole(auth.role)) {
      return clearSessionAndRedirectToLogin(request);
    }
    return redirectTo(
      request,
      getPostAuthHref(auth.locale, auth.role, auth.user),
    );
  }

  // --- Onboarding (token required; any authenticated role may pass) ---
  if (zone === 'onboarding') {
    if (!auth.token) {
      return redirectTo(request, '/login');
    }
    return nextForRequest(request);
  }

  // --- Protected zones ---
  if (!auth.token) {
    return redirectTo(request, getLoginHref(pathname, request.nextUrl.search, zone));
  }

  if (!auth.role || !isSupportedRole(auth.role)) {
    return clearSessionAndRedirectToLogin(request);
  }

  // Legacy shortcut → locale-aware student home
  if (pathname === '/student') {
    return redirectTo(
      request,
      getDashboardForRole(auth.locale, auth.role, auth.user),
    );
  }

  if (zone === 'locale-root') {
    return redirectTo(
      request,
      getDashboardForRole(auth.locale, auth.role, auth.user),
    );
  }

  if (roleCanAccessZone(auth.role, zone)) {
    if (zone === 'student') {
      // If a `user_role` cookie exists and resolves to 'Student', allow access
      // to the student area immediately (skip the profile gate).
      if (auth.role === 'Student' || (typeof auth.role === 'string' && auth.role.toLowerCase() === 'student')) {
        return nextForRequest(request);
      }

      const profileGate = getStudentProfileGateRedirect(
        pathname,
        auth.locale,
        auth.user,
      );
      if (profileGate) {
        return redirectTo(request, profileGate);
      }
    }
    return nextForRequest(request);
  }

  // Wrong role for this area → own dashboard
  if (zone !== 'unknown') {
    return redirectTo(
      request,
      getDashboardForRole(auth.locale, auth.role, auth.user),
    );
  }

  // Unclassified path: allow if authenticated (static assets already excluded by matcher)
  return nextForRequest(request);
}

export const config = {
  matcher: [
    /*
     * Skip API, Next internals, static files, images, favicon, public folder.
     */
    '/((?!api|_next/static|_next/image|favicon.ico|icon$|.*\\..*|public).*)',
  ],
};
