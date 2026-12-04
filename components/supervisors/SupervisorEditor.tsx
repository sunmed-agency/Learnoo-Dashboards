'use client';

import React, { useEffect, useState } from 'react';
import { useLocale } from 'next-intl';
import toast from 'react-hot-toast';
import { Info, Loader2, X } from 'lucide-react';
import PasswordInput from '@/components/ui/PasswordInput';
import PermissionMatrix, { Switch } from '@/components/supervisors/PermissionMatrix';
import api, { ApiError, getApiErrorMessage, type PermissionCatalog, type Supervisor, type SupervisorInput } from '@/src/lib/api';

export { withRequirements } from '@/components/supervisors/PermissionMatrix';

const inputClass = 'w-full rounded-xl border border-[#EEEEEE] bg-white px-3 py-2.5 text-[14px] text-[#111827] focus:border-[#2137D6] focus:outline-none focus:ring-2 focus:ring-[#2137D6]/20';
const labelClass = 'text-[13px] font-medium text-[#4B5563]';

interface Props {
  catalog: PermissionCatalog;
  /** null = create a new supervisor */
  supervisor: Supervisor | null;
  onClose: () => void;
  onSaved: (supervisor: Supervisor) => void;
}

export default function SupervisorEditor({ catalog, supervisor, onClose, onSaved }: Props) {
  const locale = useLocale();
  const ar = locale === 'ar';
  const isEdit = supervisor !== null;

  const [firstName, setFirstName] = useState(supervisor?.first_name ?? '');
  const [lastName, setLastName] = useState(supervisor?.last_name ?? '');
  const [email, setEmail] = useState(supervisor?.email ?? '');
  const [phone, setPhone] = useState(supervisor?.phone ?? '');
  const [password, setPassword] = useState('');
  const [active, setActive] = useState(supervisor?.active ?? true);
  const [permissions, setPermissions] = useState<Set<string>>(() => new Set(supervisor?.permissions ?? []));
  // Nothing built in: one of the owner's permission profiles (Settings → permission profiles), or the switches below.
  const profiles = catalog.profiles ?? [];
  const [profileId, setProfileId] = useState<number | null>(supervisor?.permission_profile?.id ?? null);
  const profile = profiles.find((p) => p.id === profileId) ?? null;
  const [note, setNote] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);


  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !saving) onClose(); };
    window.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = overflow; };
  }, [onClose, saving]);

  const clearError = (key: string) => setErrors((prev) => {
    if (!prev[key]) return prev;
    const next = { ...prev };
    delete next[key];
    return next;
  });

  const changePermissions = (next: Set<string>) => {
    setProfileId(null); setNote(null);
    setPermissions(next);
    clearError('permissions');
  };

  const chooseCustom = () => { setNote(null); setProfileId(null); };

  const chooseProfile = (id: number) => {
    const chosen = profiles.find((p) => p.id === id);
    if (!chosen) return;
    setNote(null); setProfileId(id);
    setPermissions(new Set(chosen.permissions));
    clearError('permissions');
  };


  const validate = () => {
    const next: Record<string, string> = {};
    if (!firstName.trim()) next.first_name = ar ? 'اكتب الاسم الأول' : 'First name is required';
    if (!lastName.trim()) next.last_name = ar ? 'اكتب اسم العائلة' : 'Last name is required';
    if (!email.trim()) next.email = ar ? 'اكتب الإيميل' : 'Email is required';
    else if (!/^\S+@\S+\.\S+$/.test(email.trim())) next.email = ar ? 'الإيميل مش مكتوب صح' : 'Email is not valid';
    if (!isEdit && !password) next.password = ar ? 'اكتب كلمة سر للمشرف' : 'Password is required';
    else if (password && password.length < 8) next.password = ar ? 'كلمة السر لازم تكون 8 حروف على الأقل' : 'Password must be at least 8 characters';
    if (profileId === null && permissions.size === 0) next.permissions = ar ? 'اختار صلاحية واحدة على الأقل' : 'Choose at least one permission';
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;
    const data: SupervisorInput = {
      first_name: firstName.trim(),
      last_name: lastName.trim(),
      email: email.trim(),
      phone: phone.trim() || null,
      active,
      ...(profileId !== null
        ? { permission_profile_id: profileId }
        : { permissions: [...permissions], permission_profile_id: null }),
    };
    if (password) data.password = password;
    setSaving(true);
    try {
      const res = isEdit ? await api.supervisors.update(supervisor.id, data) : await api.supervisors.create(data);
      toast.success(isEdit ? (ar ? 'اتحفظت التعديلات' : 'Changes saved') : (ar ? 'المشرف اتضاف' : 'Supervisor added'));
      onSaved(res.data);
    } catch (error) {
      if (error instanceof ApiError && error.errors) {
        const fieldErrors: Record<string, string> = {};
        const known: Record<string, string> = {
          email: ar ? 'الإيميل ده مستخدم في حساب تاني' : 'This email is already used by another account',
          phone: ar ? 'رقم الموبايل ده مستخدم في حساب تاني' : 'This phone number is already used by another account',
        };
        for (const [key, messages] of Object.entries(error.errors)) {
          const field = key.split('.')[0];
          const message = messages?.[0] ?? '';
          fieldErrors[field] = known[field] && /taken|exist|used|unique|مستخدم|موجود/i.test(message) ? known[field] : message;
        }
        setErrors(fieldErrors);
        const first = Object.values(fieldErrors).find(Boolean);
        toast.error(first || getApiErrorMessage(error, ar ? 'راجع البيانات' : 'Please check the form'));
      } else {
        toast.error(getApiErrorMessage(error, ar ? 'ماقدرناش نحفظ المشرف' : 'Could not save the supervisor'));
      }
    } finally {
      setSaving(false);
    }
  };

  const fieldClass = (key: string) => `${inputClass} ${errors[key] ? 'border-red-400 focus:border-red-500 focus:ring-red-200' : ''}`;
  const fieldError = (key: string) => (errors[key] ? <p className="text-[12px] text-red-600">{errors[key]}</p> : null);

  const chip = (selected: boolean) => `rounded-xl px-3.5 py-2 text-[13px] font-semibold transition ${selected ? 'bg-[#2137D6] text-white shadow-md shadow-[#2137D6]/20' : 'bg-white text-[#4B5563] ring-1 ring-[#EEEEEE] hover:bg-[#F9FAFB]'}`;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4" onMouseDown={(e) => { if (e.target === e.currentTarget && !saving) onClose(); }}>
      <form
        onSubmit={submit}
        role="dialog"
        aria-modal="true"
        aria-labelledby="supervisor-editor-title"
        className="flex max-h-[95dvh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl bg-white shadow-xl sm:rounded-2xl"
        noValidate
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#F3F4F6] px-5 py-4 sm:px-6">
          <div>
            <h2 id="supervisor-editor-title" className="text-[18px] font-bold text-[#111827]">
              {isEdit ? (ar ? 'تعديل المشرف' : 'Edit supervisor') : (ar ? 'مشرف جديد' : 'New supervisor')}
            </h2>
            <p className="mt-0.5 text-[13px] text-[#6B7280]">
              {ar ? 'المشرف بيشوف ويعمل بس اللي إنت مسموح له بيه، وكل حاجة بيعملها بتتسجل.' : 'The supervisor only sees and does what you allow, and everything they do is logged.'}
            </p>
          </div>
          <button type="button" onClick={onClose} disabled={saving} aria-label={ar ? 'إغلاق' : 'Close'} className="rounded-xl p-2 text-[#6B7280] hover:bg-[#F3F4F6]"><X className="h-5 w-5" /></button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-5 py-5 sm:px-6">
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <label htmlFor="sup-first" className={labelClass}>{ar ? 'الاسم الأول' : 'First name'}</label>
              <input id="sup-first" value={firstName} maxLength={60} onChange={(e) => { setFirstName(e.target.value); clearError('first_name'); }} className={fieldClass('first_name')} />
              {fieldError('first_name')}
            </div>
            <div className="grid gap-1.5">
              <label htmlFor="sup-last" className={labelClass}>{ar ? 'اسم العائلة' : 'Last name'}</label>
              <input id="sup-last" value={lastName} maxLength={60} onChange={(e) => { setLastName(e.target.value); clearError('last_name'); }} className={fieldClass('last_name')} />
              {fieldError('last_name')}
            </div>
            <div className="grid gap-1.5">
              <label htmlFor="sup-email" className={labelClass}>{ar ? 'الإيميل (بيدخل بيه)' : 'Email (used to sign in)'}</label>
              <input id="sup-email" type="email" dir="ltr" autoComplete="off" value={email} onChange={(e) => { setEmail(e.target.value); clearError('email'); }} className={fieldClass('email')} />
              {fieldError('email')}
            </div>
            <div className="grid gap-1.5">
              <label htmlFor="sup-phone" className={labelClass}>{ar ? 'رقم الموبايل (اختياري)' : 'Phone (optional)'}</label>
              <input id="sup-phone" type="tel" dir="ltr" value={phone} onChange={(e) => { setPhone(e.target.value); clearError('phone'); }} className={fieldClass('phone')} />
              {fieldError('phone')}
            </div>
            <div className="grid gap-1.5">
              <label htmlFor="sup-password" className={labelClass}>{ar ? 'كلمة السر' : 'Password'}</label>
              <PasswordInput id="sup-password" generator autoComplete="new-password" value={password} onValueChange={(value) => { setPassword(value); clearError('password'); }} placeholder={isEdit ? (ar ? 'سيبها فاضية لو مش عايز تغيّرها' : 'Leave empty to keep the current one') : ''} className={fieldClass('password')} />
              {fieldError('password')}
            </div>
            <div className="flex items-center gap-3 self-end rounded-xl bg-[#F9FAFB] px-3 py-2.5">
              <Switch id="sup-active" checked={active} onChange={setActive} label={ar ? 'الحساب شغال' : 'Account active'} />
              <label htmlFor="sup-active" className="cursor-pointer text-[14px] font-medium text-[#111827]">
                {active ? (ar ? 'الحساب شغال' : 'Account active') : (ar ? 'الحساب متوقف (مش هيقدر يدخل)' : 'Stopped (cannot sign in)')}
              </label>
            </div>
          </section>

          <section className="space-y-3">
            <h3 className="text-[15px] font-bold text-[#111827]">{ar ? 'نوع المشرف' : 'Supervisor type'}</h3>
            {profiles.length > 0 && (
              <div className="space-y-2 rounded-2xl bg-[#F4F5FD] p-3">
                <p className="text-[12px] font-semibold text-[#2137D6]">{ar ? 'ملفات الصلاحيات' : 'Permission profiles'}</p>
                <div className="flex flex-wrap gap-2">
                  {profiles.map((p) => (
                    <button key={p.id} type="button" onClick={() => chooseProfile(p.id)} className={chip(profileId === p.id)} aria-pressed={profileId === p.id}>
                      {p.name}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={chooseCustom} className={chip(profileId === null)} aria-pressed={profileId === null}>
                {ar ? 'مخصص (أختار بنفسي)' : 'Custom (pick myself)'}
              </button>
            </div>
            <p className="text-[12px] text-[#6B7280]">
              {ar ? 'اختار ملف صلاحيات من اللي إنت عاملهم في الإعدادات، أو علّم الصلاحيات بنفسك تحت.' : 'Pick one of your permission profiles from Settings, or tick the permissions yourself below.'}
            </p>
            {profile && (
              <p className="flex items-start gap-2 rounded-xl bg-[#F4F5FD] px-3 py-2 text-[13px] text-[#1F33C4]" role="status">
                <Info className="mt-0.5 h-4 w-4 shrink-0" />
                {ar ? `الحساب ماشي على ملف «${profile.name}»: أي تعديل في الملف من الإعدادات بيتطبّق عليه على طول. لو غيّرت صلاحية هنا، الحساب هيبقى مخصص ومش مربوط بالملف.` : `This account follows the “${profile.name}” profile: editing the profile in Settings updates it at once. Changing a permission here makes it custom and unlinks it.`}
              </p>
            )}
          </section>

          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-[15px] font-bold text-[#111827]">{ar ? 'الصلاحيات' : 'Permissions'}</h3>
              <span className="rounded-full bg-[#F4F5FD] px-2.5 py-0.5 text-[12px] font-semibold text-[#2137D6]">
                {ar ? `${permissions.size} صلاحية مختارة` : `${permissions.size} selected`}
              </span>
            </div>
            {errors.permissions && <p role="alert" className="text-[13px] text-red-600">{errors.permissions}</p>}
            {note && (
              <p className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-[13px] text-amber-800" role="status">
                <Info className="mt-0.5 h-4 w-4 shrink-0" />{note}
              </p>
            )}
            <PermissionMatrix catalog={catalog} value={permissions} onChange={changePermissions} />
          </section>
        </div>

        <div className="flex flex-col-reverse gap-2 border-t border-[#F3F4F6] px-5 py-4 sm:flex-row sm:justify-end sm:px-6">
          <button type="button" onClick={onClose} disabled={saving} className="rounded-xl border border-[#EEEEEE] bg-white px-5 py-2.5 text-[14px] font-semibold text-[#4B5563] hover:bg-[#F9FAFB] disabled:opacity-50">
            {ar ? 'إلغاء' : 'Cancel'}
          </button>
          <button type="submit" disabled={saving} className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#2137D6] px-5 py-2.5 text-[14px] font-semibold text-white shadow-md shadow-[#2137D6]/20 hover:bg-[#1C2EB8] disabled:opacity-50">
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            {isEdit ? (ar ? 'حفظ التعديلات' : 'Save changes') : (ar ? 'إضافة المشرف' : 'Add supervisor')}
          </button>
        </div>
      </form>
    </div>
  );
}
