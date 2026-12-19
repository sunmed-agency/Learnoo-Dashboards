'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { toast } from 'sonner';
import Cookies from '@/lib/cookies';
import { ApiError, authApi, getApiErrorMessage, type DeviceChangeReason } from '@/src/lib/api';
import { useAuthActions, useAuthStore } from '@/src/stores/authStore';
import AuthPageLayout from '../components/AuthLayout';
import CountryCodeSelect, { DEFAULT_COUNTRY } from '../components/CountryCodeSelect';
import { isValidLocalPhone, normalizeLocalPhone } from '@/src/lib/local-phone';

export default function LoginPage() {
  const t = useTranslations('auth.login');
  const router = useRouter();
  const { login } = useAuthActions();
  const [phone, setPhone] = useState('');
  const [country, setCountry] = useState(DEFAULT_COUNTRY);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [justRegistered, setJustRegistered] = useState(false);
  const [sessionNotice, setSessionNotice] = useState('');
  const [transferToken, setTransferToken] = useState('');
  const [requesting, setRequesting] = useState(false);
  const [requestSent, setRequestSent] = useState(false);
  // The device request form: why the device changed, and the payment receipt photo.
  const [reason, setReason] = useState<DeviceChangeReason | ''>('');
  const [receipt, setReceipt] = useState<File | null>(null);
  const locale = useLocale() || "ar";

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    if (sp.has('session')) {
      const session = sp.get('session');
      setSessionNotice(session === 'inactive' ? 'accountInactive' : session === 'device-changed' ? 'deviceChanged' : session === 'web-revoked' ? 'webRevoked' : 'sessionExpired');
      for (const key of ['pending_auth_token', 'pending_auth_user', 'pending_auth_meta', 'auth_flow', 'registration_onboarding']) sessionStorage.removeItem(key);
      useAuthStore.setState({ user: null, token: null, isAuthenticated: false, isLoading: false });
      sp.delete('session');
      window.history.replaceState(null, '', `${window.location.pathname}${sp.size ? `?${sp}` : ''}`);
    }
    if (sp.get('registered') !== '1') return;
    setJustRegistered(true);
    sp.delete('registered');
    const qs = sp.toString();
    const path = `${window.location.pathname}${qs ? `?${qs}` : ''}`;
    window.history.replaceState(null, '', path);
  }, []);

  useEffect(() => { setTransferToken(''); setRequestSent(false); setError(''); }, [phone, country]);

  return (
    <AuthPageLayout
      title={t('title')}
      subtitle={t('subtitle')}
    >
      <div className="flex flex-col gap-6">
        {sessionNotice && <p role="status" className="rounded-md border border-blue-200 bg-blue-50 p-3 text-xs text-blue-800">{t(sessionNotice)}</p>}
        {justRegistered ? (
          <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3">
            <p className="font-sans text-xs leading-5 text-emerald-800">{t('registeredSuccess')}</p>
          </div>
        ) : null}

        {/* Phone */}
        <div className="flex flex-col gap-2">
          <label className="font-sans font-medium text-[11.9px] leading-5 text-text-main">{t('phone')}</label>
          <div className="flex gap-2 min-w-0">
            <CountryCodeSelect value={country} onChange={setCountry} />
            <input
              type="tel"
              className="flex-1 min-w-0 h-10 px-3 py-[9px] bg-white border border-border-color shadow-[0px_1px_2px_rgba(0,0,0,0.05)] rounded-md font-sans text-sm leading-5 text-text-main outline-none focus:border-primary focus:shadow-[0px_0px_0px_3px_rgba(33,55,214,0.1)] transition-colors placeholder:text-text-placeholder"
              placeholder={t('phonePlaceholder')}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          </div>
        </div>

        {error && (
          <div className="p-3 bg-red-50 border border-red-200 rounded-md">
            <p role="alert" className="font-sans text-xs leading-5 text-red-600">{error}</p>
            {transferToken && !requestSent && (
              <div className="mt-3 flex flex-col gap-2.5 rounded-md border border-[#2137D6]/15 bg-white p-3">
                <label className="flex flex-col gap-1 text-xs font-medium text-text-main">
                  {t('deviceReason')}
                  <select value={reason} onChange={(e) => setReason(e.target.value as DeviceChangeReason)} className="h-9 rounded-md border border-border-color bg-white px-2 text-sm outline-none focus:border-primary">
                    <option value="" disabled>{t('deviceReasonPick')}</option>
                    <option value="lost_or_broken">{t('deviceReasons.lost_or_broken')}</option>
                    <option value="new_device">{t('deviceReasons.new_device')}</option>
                    <option value="other">{t('deviceReasons.other')}</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-xs font-medium text-text-main">
                  {t('deviceReceipt')}
                  <input type="file" accept="image/*" onChange={(e) => setReceipt(e.target.files?.[0] ?? null)} className="text-xs file:me-2 file:rounded-md file:border-0 file:bg-[#2137D6]/10 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-[#2137D6]" />
                </label>
                <button type="button" disabled={requesting || loading || !reason || !receipt} onClick={handleTransferRequest} className="inline-flex items-center justify-center gap-1 rounded-lg bg-[#2137D6] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[#1C2EB8] disabled:opacity-50">{requesting ? t('sendingDeviceRequest') : t('sendDeviceRequest')}</button>
              </div>
            )}
          </div>
        )}

        {requestSent && <p role="status" className="rounded-md border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">{t('deviceRequestSent')}</p>}

        {/* Sign In Button */}
        <button
          onClick={handleLogin}
          disabled={loading}
          className="w-full h-9 bg-primary border-none rounded-lg font-sans font-medium text-[11.9px] leading-5 text-white cursor-pointer hover:opacity-90 active:scale-[0.99] transition-all disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {loading ? t('signingIn') : t('signIn')}
        </button>

        {/* Links */}
        <div className="flex flex-col gap-2 text-center">
          <p className="font-sans text-xs leading-5 text-text-muted">
            <Link href="/parent-login" virtual-link-type="internal" className="font-sans font-medium text-xs text-primary hover:opacity-80 transition-opacity">
              {t('parentLink')}
            </Link>
          </p>
          <p className="font-sans text-xs leading-5 text-text-muted">
            <Link href="/admin-login" virtual-link-type="internal" className="font-sans font-medium text-xs text-primary hover:opacity-80 transition-opacity">
              {t('adminLink')}
            </Link>
          </p>
          <p className="font-sans text-xs leading-5 text-text-muted">
            {t('noAccount')}{' '}
            <Link href="/create-account" virtual-link-type="internal" className="font-sans font-medium text-xs text-primary hover:opacity-80 transition-opacity">
              {t('createAccount')}
            </Link>
          </p>

        </div>
      </div>
    </AuthPageLayout>
  );

  async function handleLogin() {
    if (!phone) {
      setError(t('errors.missingFields'));
      return;
    }

    if (!isValidLocalPhone(country.iso, phone)) {
      setError(t('errors.localPhoneFormat'));
      return;
    }

    setLoading(true);
    setError('');
    setTransferToken('');
    setRequestSent(false);

    try {
      const ph = normalizeLocalPhone(phone);
      if (!ph) {
        setError(t('errors.missingFields'));
        return;
      }

      await login({
        phone: `${country.code}${ph}`,
        device_name: 'learnoo-web',
      } as any);

      sessionStorage.removeItem('registration_onboarding');
      // Ensure any leftover registration flow flag is cleared so login flow is not
      // mistaken for a registration that should go to complete-profile.
      try {
        sessionStorage.removeItem('auth_flow');
      } catch { }
      try {
        Cookies.set('auth_flow', 'login');
      } catch { }
      // Redirect to verification page - user must verify OTP before accessing dashboard
      // Note: We don't call fetchCurrentUser() here because token is not in cookies yet
      // A shared exam / live session link the student opened signed out goes along.
      const next = new URLSearchParams(window.location.search).get('next');
      router.push(next ? `/verification-code?next=${encodeURIComponent(next)}` : '/verification-code');
    } catch (err: unknown) {
      // "App only": students use the mobile app; the page with the store links explains it.
      if (err instanceof ApiError && err.code === 'app_only_mode') {
        router.replace('/app-only');
        return;
      }
      const message = getApiErrorMessage(err, t('errors.loginFailed'));
      if (err instanceof ApiError && err.code === 'device_transfer_required') setTransferToken(err.transferToken || '');
      else toast.error(message);
      setError(message);
    } finally {
      setLoading(false);
    }
  }

  async function handleTransferRequest() {
    setRequesting(true);
    try {
      if (!reason || !receipt) return;
      await authApi.requestDeviceTransfer(transferToken, reason, receipt);
      setRequestSent(true);
      setError('');
    } catch (err) {
      setError(getApiErrorMessage(err, t('errors.loginFailed')));
    } finally {
      setRequesting(false);
    }
  }
}
