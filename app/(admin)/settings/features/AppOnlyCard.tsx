'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useQueryClient } from '@tanstack/react-query';
import { ExternalLink, LogOut, Smartphone } from 'lucide-react';
import toast from 'react-hot-toast';
import { platformFeatureApi, getApiErrorMessage } from '@/src/lib/api';
import { useUpdatePlatformFeature } from '@/src/hooks';

const APP_ONLY_KEY = 'feature_app_only_mode';

/**
 * "App only" for the final-review period: students on the website see a page asking them
 * to download the app, and the owner can sign every student out of browsers at once
 * (students in the app stay signed in). Each action applies at once, after a confirmation.
 */
export default function AppOnlyCard({ value, revokedAt }: { value: string | undefined; revokedAt: string | undefined }) {
  const t = useTranslations('featureControl.appOnly');
  const locale = useLocale();
  const queryClient = useQueryClient();
  const updateFeature = useUpdatePlatformFeature();
  const [confirming, setConfirming] = useState<'on' | 'off' | 'revoke' | null>(null);
  const [revoking, setRevoking] = useState(false);
  const enabled = value === '1' || value === 'true';
  const lastRevoked = revokedAt && /^\d+$/.test(revokedAt)
    ? new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(Number(revokedAt) * 1000))
    : null;

  async function setMode(next: boolean) {
    try {
      await updateFeature.mutateAsync({ key: APP_ONLY_KEY, value: next ? '1' : '0' });
      toast.success(next ? t('turnedOn') : t('turnedOff'));
    } catch (error) {
      toast.error(getApiErrorMessage(error, t('failed')));
    } finally {
      setConfirming(null);
    }
  }

  async function revoke() {
    setRevoking(true);
    try {
      const response = await platformFeatureApi.revokeWebSessions();
      toast.success(response.message || t('revoked'));
      await queryClient.invalidateQueries({ queryKey: ['platformFeature'] });
    } catch (error) {
      toast.error(getApiErrorMessage(error, t('failed')));
    } finally {
      setRevoking(false);
      setConfirming(null);
    }
  }

  const busy = updateFeature.isPending || revoking;

  return (
    <section className="bg-white rounded-2xl border border-[#F1F5F9] shadow-sm overflow-hidden">
      <div className="p-6 border-b border-[#F1F5F9] flex items-start gap-4">
        <div className="w-10 h-10 rounded-xl grid place-items-center shrink-0 bg-[#FFF7ED] text-[#EA580C]"><Smartphone className="w-5 h-5" /></div>
        <div className="flex-1">
          <h2 className="text-[16px] font-bold text-[#1E293B]">{t('title')}</h2>
          <p className="text-[13px] text-[#64748B] mt-1">{t('description')}</p>
        </div>
        <a href="/app-only" target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 text-[13px] font-semibold text-[#2137D6] hover:underline shrink-0">
          <ExternalLink className="w-4 h-4" />{t('preview')}
        </a>
      </div>

      <div className="grid md:grid-cols-2 divide-y md:divide-y-0 md:divide-x rtl:md:divide-x-reverse divide-[#F1F5F9]">
        <div className="p-6 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-[14px] font-semibold text-[#1E293B]">{t('modeName')}</p>
              <p className="text-[12px] text-[#94A3B8] mt-0.5">{t('modeDescription')}</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              aria-label={t('modeName')}
              disabled={busy}
              onClick={() => setConfirming(enabled ? 'off' : 'on')}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors focus:outline-none focus:ring-2 focus:ring-[#2137D6] focus:ring-offset-2 disabled:opacity-50 ${enabled ? 'bg-[#EA580C]' : 'bg-[#E2E8F0]'}`}
            >
              <span className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${enabled ? 'translate-x-5 rtl:-translate-x-5' : 'translate-x-0'}`} />
            </button>
          </div>
          <p className={`self-start rounded-full px-3 py-1 text-[12px] font-semibold ${enabled ? 'bg-[#FFF7ED] text-[#C2410C]' : 'bg-[#F1F5F9] text-[#64748B]'}`}>
            {enabled ? t('statusOn') : t('statusOff')}
          </p>
        </div>

        <div className="p-6 flex flex-col gap-3">
          <div>
            <p className="text-[14px] font-semibold text-[#1E293B]">{t('revokeName')}</p>
            <p className="text-[12px] text-[#94A3B8] mt-0.5">{t('revokeDescription')}</p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => setConfirming('revoke')}
            className="self-start flex items-center gap-2 px-4 py-2.5 text-[14px] font-semibold text-[#DC2626] bg-white border border-[#FECACA] hover:bg-[#FEF2F2] rounded-xl transition-colors disabled:opacity-50"
          >
            <LogOut className="w-4 h-4" />{revoking ? t('revoking') : t('revokeButton')}
          </button>
          <p className="text-[12px] text-[#94A3B8]">{lastRevoked ? t('lastRevoked', { date: lastRevoked }) : t('neverRevoked')}</p>
        </div>
      </div>

      {confirming && (
        <div role="alertdialog" aria-modal="true" aria-labelledby="app-only-confirm" className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" onClick={() => !busy && setConfirming(null)}>
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 id="app-only-confirm" className="text-[16px] font-bold text-[#1E293B]">{t(`confirm.${confirming}.title`)}</h3>
            <p className="mt-2 text-[14px] leading-6 text-[#475569]">{t(`confirm.${confirming}.text`)}</p>
            <div className="mt-6 flex justify-end gap-3">
              <button type="button" disabled={busy} onClick={() => setConfirming(null)} className="px-4 py-2 text-[14px] font-semibold text-[#4B5563] border border-[#E5E7EB] rounded-xl hover:bg-[#F9FAFB]">{t('cancel')}</button>
              <button
                type="button"
                disabled={busy}
                onClick={() => (confirming === 'revoke' ? revoke() : setMode(confirming === 'on'))}
                className={`px-4 py-2 text-[14px] font-semibold text-white rounded-xl disabled:opacity-50 ${confirming === 'off' ? 'bg-[#2137D6] hover:bg-[#1C2EB8]' : 'bg-[#DC2626] hover:bg-[#B91C1C]'}`}
              >
                {busy ? t('working') : t(`confirm.${confirming}.action`)}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
