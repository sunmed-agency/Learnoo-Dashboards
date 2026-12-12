import { NextRequest, NextResponse } from 'next/server';

export function GET(request: NextRequest) {
  const requested = request.nextUrl.searchParams.get('reason');
  const reason = requested === 'inactive' || requested === 'device-changed' || requested === 'web-revoked' ? requested : 'expired';
  // "App only": the student is sent to the page asking them to use the app.
  const location = requested === 'app-only' ? '/app-only' : `/login?session=${reason}`;
  const response = new NextResponse(null, { status: 307, headers: { Location: location } });
  for (const name of ['token', 'user_role', 'user_data', 'auth_flow']) response.cookies.delete(name);
  response.headers.set('Cache-Control', 'no-store');
  return response;
}
