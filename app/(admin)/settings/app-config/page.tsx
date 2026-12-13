'use client';

import React, { useState } from 'react';
import { useTranslations } from 'next-intl';
import toast, { Toaster } from 'react-hot-toast';
import { AlertTriangle, ChevronDown, ChevronUp, Plus, Trash2, X } from 'lucide-react';
import SettingsPageHeader from '@/components/settings/SettingsPageHeader';
import SettingsSection from '@/components/settings/SettingsSection';
import { useAppConfig, useSaveAppConfig } from '@/src/hooks';
import { ApiError, getApiErrorMessage } from '@/src/lib/api';
import {
  APP_FEATURES,
  CONTACT_LINKS,
  LINK_MAX,
  LIST_MAX,
  MAINTENANCE_MESSAGE_MAX,
  NUMBER_FIELDS,
  SLEEP_TIMER_MAX_MINUTES,
  SPEED_OPTIONS,
  TEXTS_MAX,
  TEXT_LANGUAGES,
  TEXT_MAX_LENGTH,
  appConfigFormErrors,
  appConfigPayload,
  appConfigToForm,
  newTextRow,
  serverErrorsFor,
  type AppConfigErrorCode,
  type AppConfigForm,
  type NumberField,
  type TextLanguage,
  type TextRow,
} from '@/src/lib/app-config';

const inputClass = 'w-full px-4 py-2.5 bg-white border rounded-xl text-[14px] text-[#111827] focus:outline-none focus:ring-2 focus:ring-[#2137D6]/20 focus:border-[#2137D6] transition-all hover:border-[#D1D5DB]';
const labelClass = 'text-[13px] font-medium text-[#4B5563]';
const iconButtonClass = 'p-1.5 rounded-lg text-[#6B7280] hover:bg-black/5 transition-colors disabled:opacity-30 disabled:cursor-not-allowed focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2137D6]/40';

function Switch({ checked, onChange, labelledBy, label }: { checked: boolean; onChange: () => void; labelledBy?: string; label?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-labelledby={labelledBy}
      aria-label={label}
      onClick={onChange}
      className={`relative inline-flex h-[24px] w-[44px] shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2137D6]/40 ${checked ? 'bg-[#2137D6]' : 'bg-[#E5E7EB]'}`}
    >
      <span className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${checked ? 'translate-x-5 rtl:-translate-x-5' : 'translate-x-0'}`} />
    </button>
  );
}

function ErrorLines({ id, messages }: { id?: string; messages: string[] }) {
  if (messages.length === 0) return null;
  return (
    <div id={id} role="alert" className="space-y-0.5">
      {messages.map((message, index) => <p key={index} className="text-sm text-red-600">{message}</p>)}
    </div>
  );
}

export default function AppConfigSettingsPage() {
  const t = useTranslations('appConfigSettings');
  const { data: saved, isLoading, isError, refetch } = useAppConfig();
  const save = useSaveAppConfig();
  // Unsaved edits; until the first edit the form shows what the server has.
  const [draft, setDraft] = useState<AppConfigForm | null>(null);
  // The server's values as a form, rebuilt only when the server answers again (so text rows keep their ids).
  const [savedForm, setSavedForm] = useState<{ source: unknown; form: AppConfigForm } | null>(null);
  const [clientErrors, setClientErrors] = useState<Record<string, AppConfigErrorCode>>({});
  const [serverErrors, setServerErrors] = useState<Record<string, string[]> | null>(null);
  const [sleepInput, setSleepInput] = useState('');
  const [sleepInputInvalid, setSleepInputInvalid] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  if (saved && savedForm?.source !== saved) {
    setSavedForm({ source: saved, form: appConfigToForm(saved) });
  }
  const form = draft ?? (savedForm?.source === saved ? savedForm?.form : null) ?? null;
  const busy = isLoading || save.isPending;

  const edit = (next: AppConfigForm, ...touched: string[]) => {
    setDraft(next);
    if (touched.length > 0) {
      setClientErrors((prev) => Object.fromEntries(Object.entries(prev).filter(([key]) => !touched.includes(key))));
      setServerErrors((prev) => (prev ? Object.fromEntries(Object.entries(prev).filter(([key]) => !touched.some((field) => key === field || key.startsWith(`${field}.`)))) : prev));
    }
  };

  const errorText = (field: string): string[] => {
    const code = clientErrors[field];
    const local: string[] = [];
    if (code === 'numberRange') local.push(t('errors.numberRange', NUMBER_FIELDS[field as NumberField]));
    else if (code === 'messageTooLong') local.push(t('errors.messageTooLong', { max: MAINTENANCE_MESSAGE_MAX }));
    else if (code === 'textTooLong') local.push(t('errors.textTooLong', { max: TEXT_MAX_LENGTH }));
    else if (code === 'textsTooMany') local.push(t('errors.textsTooMany', { max: TEXTS_MAX }));
    else if (code) local.push(t(`errors.${code}`));
    return local;
  };
  const errorsOf = (field: string): string[] => [...errorText(field), ...serverErrorsFor(serverErrors, field)];

  const handleSave = async () => {
    if (!form) return;
    const errors = appConfigFormErrors(form);
    setClientErrors(errors);
    setServerErrors(null);
    if (Object.keys(errors).length > 0) {
      if (NUMBER_FIELD_IS_ADVANCED.some((field) => errors[field])) setAdvancedOpen(true);
      toast.error(t('invalid'));
      return;
    }
    try {
      await save.mutateAsync(appConfigPayload(form));
      setDraft(null);
      toast.success(t('saved'));
    } catch (error) {
      if (error instanceof ApiError && error.status === 422 && error.errors) {
        setServerErrors(error.errors);
        if (Object.keys(error.errors).some((key) => key.startsWith('protection.') || key.startsWith('auth.'))) setAdvancedOpen(true);
        toast.error(t('invalid'));
        return;
      }
      toast.error(getApiErrorMessage(error, t('saveFailed')));
    }
  };

  const handleCancel = () => {
    setDraft(null);
    setClientErrors({});
    setServerErrors(null);
    setSleepInput('');
    setSleepInputInvalid(false);
  };

  const handleReset = async () => {
    if (!window.confirm(t('resetConfirm'))) return;
    try {
      await save.mutateAsync({});
      handleCancel();
      toast.success(t('resetDone'));
    } catch (error) {
      toast.error(getApiErrorMessage(error, t('resetFailed')));
    }
  };

  const sleepLabel = (minutes: number) => (minutes === 0 ? t('player.sleepOff') : t('player.minutes', { count: minutes }));

  const addSleepOption = () => {
    if (!form) return;
    const raw = sleepInput.trim();
    const minutes = Number(raw);
    if (!/^\d+$/.test(raw) || minutes > SLEEP_TIMER_MAX_MINUTES || form.sleepTimerMinutes.includes(minutes) || form.sleepTimerMinutes.length >= LIST_MAX) {
      setSleepInputInvalid(true);
      return;
    }
    edit({ ...form, sleepTimerMinutes: [...form.sleepTimerMinutes, minutes].sort((a, b) => a - b) }, 'player.sleep_timer_minutes');
    setSleepInput('');
    setSleepInputInvalid(false);
  };

  const moveSection = (index: number, step: -1 | 1) => {
    if (!form) return;
    const target = index + step;
    if (target < 0 || target >= form.sections.length) return;
    const sections = [...form.sections];
    [sections[index], sections[target]] = [sections[target], sections[index]];
    edit({ ...form, sections }, 'home.sections');
  };

  const moveTab = (index: number, step: -1 | 1) => {
    if (!form) return;
    const target = index + step;
    if (target < 0 || target >= form.courseTabs.length) return;
    const courseTabs = [...form.courseTabs];
    [courseTabs[index], courseTabs[target]] = [courseTabs[target], courseTabs[index]];
    edit({ ...form, courseTabs }, 'course.tabs');
  };

  const setRows = (language: TextLanguage, rows: TextRow[], ...touched: string[]) => {
    if (!form) return;
    edit({ ...form, texts: { ...form.texts, [language]: rows } }, `texts.${language}`, ...touched);
  };

  const numberField = (field: NumberField, label: string, help: string) => {
    if (!form) return null;
    const id = `app-config-${field.replace('.', '-')}`;
    const errors = errorsOf(field);
    const invalid = errors.length > 0;
    return (
      <div className="grid grid-cols-1 gap-1.5">
        <label htmlFor={id} className={labelClass}>{label}</label>
        <input
          id={id}
          type="number"
          dir="ltr"
          inputMode="numeric"
          min={NUMBER_FIELDS[field].min}
          max={NUMBER_FIELDS[field].max}
          step={1}
          value={form.numbers[field]}
          onChange={(e) => edit({ ...form, numbers: { ...form.numbers, [field]: e.target.value } }, field)}
          aria-invalid={invalid}
          aria-describedby={`${id}-help`}
          className={`${inputClass} max-w-[200px] ${invalid ? 'border-red-500' : 'border-[#EEEEEE]'}`}
        />
        <div id={`${id}-help`}>
          <p className="text-sm text-gray-500">{help} {t('range', NUMBER_FIELDS[field])}</p>
          <ErrorLines messages={errors} />
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col h-full">
      <Toaster position="top-right" />
      <SettingsPageHeader title={t('title')} description={t('description')} />

      {isError && !form ? (
        <SettingsSection>
          <p className="text-[14px] text-red-600 mb-4">{t('loadFailed')}</p>
          <button
            type="button"
            onClick={() => refetch()}
            className="px-5 py-2.5 text-[14px] font-semibold text-[#4B5563] bg-white border border-[#EEEEEE] hover:bg-[#F9FAFB] rounded-xl transition-colors hover:border-[#D1D5DB]"
          >
            {t('retry')}
          </button>
        </SettingsSection>
      ) : isLoading || !form ? (
        <SettingsSection>
          <div className="space-y-6 animate-pulse">
            {[0, 1, 2].map((i) => <div key={i} className="h-10 w-full bg-gray-200 rounded-xl" />)}
          </div>
        </SettingsSection>
      ) : (
        <>
          {/* Maintenance mode */}
          <SettingsSection title={t('maintenance.title')}>
            <div className="space-y-6">
              <div className="flex items-start gap-4">
                <Switch
                  checked={form.maintenance.enabled}
                  labelledBy="app-config-maintenance-label"
                  onChange={() => edit({ ...form, maintenance: { ...form.maintenance, enabled: !form.maintenance.enabled } }, 'maintenance.enabled')}
                />
                <div>
                  <p id="app-config-maintenance-label" className="text-[14px] font-medium text-[#111827]">{t('maintenance.label')}</p>
                  <p className="text-[13px] text-[#6B7280] mt-1">{t('maintenance.description')}</p>
                </div>
              </div>
              <div
                role="note"
                className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-[13px] ${form.maintenance.enabled ? 'border-red-200 bg-red-50 text-red-700' : 'border-amber-200 bg-amber-50 text-amber-800'}`}
              >
                <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" strokeWidth={1.75} aria-hidden="true" />
                <p className="font-medium">{t('maintenance.warning')}</p>
              </div>
              <ErrorLines messages={errorsOf('maintenance.enabled')} />
              {(['message_ar', 'message_en'] as const).map((field) => {
                const id = `app-config-maintenance-${field}`;
                const errors = errorsOf(`maintenance.${field}`);
                return (
                  <div key={field} className="grid grid-cols-1 gap-1.5">
                    <label htmlFor={id} className={labelClass}>{t(field === 'message_ar' ? 'maintenance.messageAr' : 'maintenance.messageEn')}</label>
                    <textarea
                      id={id}
                      rows={2}
                      dir={field === 'message_ar' ? 'rtl' : 'ltr'}
                      maxLength={MAINTENANCE_MESSAGE_MAX}
                      value={form.maintenance[field]}
                      onChange={(e) => edit({ ...form, maintenance: { ...form.maintenance, [field]: e.target.value } }, `maintenance.${field}`)}
                      aria-invalid={errors.length > 0}
                      aria-describedby={`${id}-help`}
                      className={`${inputClass} ${errors.length > 0 ? 'border-red-500' : 'border-[#EEEEEE]'}`}
                    />
                    <div id={`${id}-help`}>
                      <p className="text-sm text-gray-500">{t('maintenance.messageHelp', { max: MAINTENANCE_MESSAGE_MAX })}</p>
                      <ErrorLines messages={errors} />
                    </div>
                  </div>
                );
              })}
            </div>
          </SettingsSection>

          {/* Home sections */}
          <SettingsSection title={t('home.title')}>
            <p className="text-[13px] text-[#6B7280] -mt-3 mb-5">{t('home.description')}</p>
            <ol className="space-y-2">
              {form.sections.map((section, index) => {
                const name = t(`home.sections.${section.name}`);
                return (
                  <li
                    key={section.name}
                    className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 ${section.visible ? 'border-[#EEEEEE] bg-white' : 'border-dashed border-[#E5E7EB] bg-[#F9FAFB]'}`}
                  >
                    <span className="w-6 text-center text-[13px] font-semibold text-[#9CA3AF]" aria-hidden="true">{index + 1}</span>
                    <span className={`flex-1 text-[14px] font-medium ${section.visible ? 'text-[#111827]' : 'text-[#9CA3AF]'}`}>
                      {name}
                      {!section.visible && <span className="ms-2 text-[12px] font-normal">({t('home.hidden')})</span>}
                    </span>
                    <button type="button" className={iconButtonClass} disabled={index === 0} onClick={() => moveSection(index, -1)} aria-label={t('home.moveUp', { name })} title={t('home.moveUp', { name })}>
                      <ChevronUp className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <button type="button" className={iconButtonClass} disabled={index === form.sections.length - 1} onClick={() => moveSection(index, 1)} aria-label={t('home.moveDown', { name })} title={t('home.moveDown', { name })}>
                      <ChevronDown className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <Switch
                      checked={section.visible}
                      label={t('home.toggle', { name })}
                      onChange={() => edit({ ...form, sections: form.sections.map((item) => (item.name === section.name ? { ...item, visible: !item.visible } : item)) }, 'home.sections')}
                    />
                  </li>
                );
              })}
            </ol>
            <div className="mt-3"><ErrorLines messages={errorsOf('home.sections')} /></div>
          </SettingsSection>

          {/* How many items each home section shows */}
          <SettingsSection title={t('limits.title')}>
            <p className="text-[13px] text-[#6B7280] -mt-3 mb-5">{t('limits.description')}</p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {(['continue_watching', 'latest_exams', 'latest_posts', 'libraries', 'live_classes', 'notes'] as const).map((name) => (
                <React.Fragment key={name}>{numberField(`limits.${name}` as NumberField, t(`home.sections.${name}`), t('limits.help'))}</React.Fragment>
              ))}
            </div>
          </SettingsSection>

          {/* Course page tabs */}
          <SettingsSection title={t('courseTabs.title')}>
            <p className="text-[13px] text-[#6B7280] -mt-3 mb-5">{t('courseTabs.description')}</p>
            <ol className="space-y-2">
              {form.courseTabs.map((tab, index) => {
                const name = t(`courseTabs.tabs.${tab.name}`);
                return (
                  <li
                    key={tab.name}
                    className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 ${tab.visible ? 'border-[#EEEEEE] bg-white' : 'border-dashed border-[#E5E7EB] bg-[#F9FAFB]'}`}
                  >
                    <span className="w-6 text-center text-[13px] font-semibold text-[#9CA3AF]" aria-hidden="true">{index + 1}</span>
                    <span className={`flex-1 text-[14px] font-medium ${tab.visible ? 'text-[#111827]' : 'text-[#9CA3AF]'}`}>
                      {name}
                      {!tab.visible && <span className="ms-2 text-[12px] font-normal">({t('home.hidden')})</span>}
                    </span>
                    <button type="button" className={iconButtonClass} disabled={index === 0} onClick={() => moveTab(index, -1)} aria-label={t('home.moveUp', { name })} title={t('home.moveUp', { name })}>
                      <ChevronUp className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <button type="button" className={iconButtonClass} disabled={index === form.courseTabs.length - 1} onClick={() => moveTab(index, 1)} aria-label={t('home.moveDown', { name })} title={t('home.moveDown', { name })}>
                      <ChevronDown className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <Switch
                      checked={tab.visible}
                      label={t('home.toggle', { name })}
                      onChange={() => edit({ ...form, courseTabs: form.courseTabs.map((item) => (item.name === tab.name ? { ...item, visible: !item.visible } : item)) }, 'course.tabs')}
                    />
                  </li>
                );
              })}
            </ol>
            <div className="mt-3"><ErrorLines messages={errorsOf('course.tabs')} /></div>
          </SettingsSection>

          {/* Switches for newer parts of the app */}
          <SettingsSection title={t('features.title')}>
            <p className="text-[13px] text-[#6B7280] -mt-3 mb-5">{t('features.description')}</p>
            <div className="space-y-4">
              {APP_FEATURES.map((name) => (
                <div key={name} className="flex items-start gap-4">
                  <Switch
                    checked={form.features[name]}
                    labelledBy={`app-config-feature-${name}`}
                    onChange={() => edit({ ...form, features: { ...form.features, [name]: !form.features[name] } }, `features.${name}`)}
                  />
                  <div>
                    <p id={`app-config-feature-${name}`} className="text-[14px] font-medium text-[#111827]">{t(`features.${name}.label`)}</p>
                    <p className="text-[13px] text-[#6B7280] mt-1">{t(`features.${name}.description`)}</p>
                  </div>
                </div>
              ))}
            </div>
          </SettingsSection>

          {/* Contact links on the student profile */}
          <SettingsSection title={t('contact.title')}>
            <p className="text-[13px] text-[#6B7280] -mt-3 mb-5">{t('contact.description')}</p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {CONTACT_LINKS.map((name) => {
                const id = `app-config-contact-${name}`;
                const errors = errorsOf(`contact.${name}`);
                return (
                  <div key={name} className="grid grid-cols-1 gap-1.5">
                    <label htmlFor={id} className={labelClass}>{t(`contact.${name}`)}</label>
                    <input
                      id={id}
                      type="url"
                      dir="ltr"
                      maxLength={LINK_MAX}
                      placeholder="https://"
                      value={form.contact[name]}
                      onChange={(e) => edit({ ...form, contact: { ...form.contact, [name]: e.target.value } }, `contact.${name}`)}
                      aria-invalid={errors.length > 0}
                      className={`${inputClass} ${errors.length > 0 ? 'border-red-500' : 'border-[#EEEEEE]'}`}
                    />
                    <ErrorLines messages={errors} />
                  </div>
                );
              })}
            </div>
          </SettingsSection>

          {/* Player */}
          <SettingsSection title={t('player.title')}>
            <div className="space-y-6">
              <div className="grid grid-cols-1 gap-2">
                <p id="app-config-speeds-label" className={labelClass}>{t('player.speeds')}</p>
                <div role="group" aria-labelledby="app-config-speeds-label" className="flex flex-wrap gap-2" dir="ltr">
                  {SPEED_OPTIONS.map((speed) => {
                    const locked = speed === 1;
                    const checked = locked || form.speeds.includes(speed);
                    return (
                      <label
                        key={speed}
                        className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-[13px] font-medium transition-colors ${checked ? 'border-[#2137D6] bg-[#2137D6]/5 text-[#2137D6]' : 'border-[#E5E7EB] bg-white text-[#4B5563]'} ${locked ? 'opacity-70 cursor-not-allowed' : 'cursor-pointer hover:border-[#2137D6]/50'}`}
                      >
                        <input
                          type="checkbox"
                          className="h-3.5 w-3.5 accent-[#2137D6]"
                          checked={checked}
                          disabled={locked}
                          onChange={() => edit({ ...form, speeds: checked ? form.speeds.filter((item) => item !== speed) : [...form.speeds, speed].sort((a, b) => a - b) }, 'player.speeds')}
                        />
                        {speed}x
                      </label>
                    );
                  })}
                </div>
                <p className="text-sm text-gray-500">{t('player.speedsHelp')}</p>
                <ErrorLines messages={errorsOf('player.speeds')} />
              </div>

              <div className="grid grid-cols-1 gap-2">
                <p id="app-config-sleep-label" className={labelClass}>{t('player.sleepTimer')}</p>
                <ul aria-labelledby="app-config-sleep-label" className="flex flex-wrap gap-2">
                  {form.sleepTimerMinutes.map((minutes) => (
                    <li key={minutes} className="inline-flex items-center gap-1 rounded-full border border-[#E5E7EB] bg-[#F9FAFB] ps-3.5 pe-1.5 py-1 text-[13px] font-medium text-[#374151]">
                      {sleepLabel(minutes)}
                      <button
                        type="button"
                        className="p-1 rounded-full text-[#6B7280] hover:bg-black/10 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2137D6]/40"
                        onClick={() => edit({ ...form, sleepTimerMinutes: form.sleepTimerMinutes.filter((item) => item !== minutes) }, 'player.sleep_timer_minutes')}
                        aria-label={t('player.sleepRemove', { name: sleepLabel(minutes) })}
                      >
                        <X className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    dir="ltr"
                    inputMode="numeric"
                    min={0}
                    max={SLEEP_TIMER_MAX_MINUTES}
                    step={1}
                    placeholder={t('player.sleepPlaceholder')}
                    aria-label={t('player.sleepPlaceholder')}
                    aria-invalid={sleepInputInvalid}
                    value={sleepInput}
                    onChange={(e) => { setSleepInput(e.target.value); setSleepInputInvalid(false); }}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addSleepOption(); } }}
                    className={`${inputClass} max-w-[140px] ${sleepInputInvalid ? 'border-red-500' : 'border-[#EEEEEE]'}`}
                  />
                  <button
                    type="button"
                    onClick={addSleepOption}
                    disabled={form.sleepTimerMinutes.length >= LIST_MAX}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 text-[14px] font-semibold text-[#2137D6] bg-white border border-[#2137D6]/30 hover:bg-[#2137D6]/5 rounded-xl transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    <Plus className="w-4 h-4" aria-hidden="true" />
                    {t('player.sleepAdd')}
                  </button>
                </div>
                <p className="text-sm text-gray-500">{t('player.sleepTimerHelp', { max: SLEEP_TIMER_MAX_MINUTES, count: LIST_MAX })}</p>
                {sleepInputInvalid && (
                  <p role="alert" className="text-sm text-red-600">
                    {form.sleepTimerMinutes.length >= LIST_MAX ? t('player.sleepFull', { count: LIST_MAX }) : t('player.sleepInvalid', { max: SLEEP_TIMER_MAX_MINUTES })}
                  </p>
                )}
                <ErrorLines messages={errorsOf('player.sleep_timer_minutes')} />
              </div>

              {numberField('player.heartbeat_seconds', t('player.heartbeat'), t('player.heartbeatHelp'))}
              {numberField('player.resume_min_seconds', t('player.resume'), t('player.resumeHelp'))}
            </div>
          </SettingsSection>

          {/* Text overrides */}
          <SettingsSection title={t('texts.title')}>
            <p className="text-[13px] text-[#6B7280] -mt-3 mb-6">{t('texts.help')}</p>
            <div className="space-y-8">
              {TEXT_LANGUAGES.map((language) => {
                const rows = form.texts[language];
                return (
                  <div key={language}>
                    <h3 className="text-[14px] font-semibold text-[#111827] mb-3">{t(`texts.languages.${language}`)}</h3>
                    {rows.length === 0 ? (
                      <p className="text-[13px] text-[#9CA3AF] mb-3">{t('texts.empty')}</p>
                    ) : (
                      <div className="overflow-x-auto mb-3">
                        <table className="w-full min-w-[520px] border-separate border-spacing-y-2">
                          <thead>
                            <tr className="text-start text-[12px] font-medium text-[#6B7280]">
                              <th scope="col" className="w-[38%] text-start font-medium pe-3">{t('texts.key')}</th>
                              <th scope="col" className="text-start font-medium pe-3">{t('texts.text')}</th>
                              <th scope="col" className="w-10"><span className="sr-only">{t('texts.remove')}</span></th>
                            </tr>
                          </thead>
                          <tbody>
                            {rows.map((row) => {
                              const at = `texts.${language}.${row.id}`;
                              const rowErrors = errorText(at);
                              const code = clientErrors[at];
                              const keyInvalid = code === 'textKeyInvalid' || code === 'textKeyDuplicate';
                              const textInvalid = code === 'textEmpty' || code === 'textTooLong';
                              const change = (patch: Partial<TextRow>) => setRows(language, rows.map((item) => (item.id === row.id ? { ...item, ...patch } : item)), at);
                              return (
                                <tr key={row.id} className="align-top">
                                  <td className="pe-3">
                                    <input
                                      type="text"
                                      dir="ltr"
                                      placeholder="course.watch"
                                      spellCheck={false}
                                      autoCapitalize="none"
                                      aria-label={t('texts.key')}
                                      aria-invalid={keyInvalid}
                                      value={row.key}
                                      onChange={(e) => change({ key: e.target.value })}
                                      className={`${inputClass} font-mono text-[13px] ${keyInvalid ? 'border-red-500' : 'border-[#EEEEEE]'}`}
                                    />
                                  </td>
                                  <td className="pe-3">
                                    <textarea
                                      rows={1}
                                      dir={language === 'ar' ? 'rtl' : 'ltr'}
                                      maxLength={TEXT_MAX_LENGTH}
                                      aria-label={t('texts.text')}
                                      aria-invalid={textInvalid}
                                      value={row.text}
                                      onChange={(e) => change({ text: e.target.value })}
                                      className={`${inputClass} min-h-[44px] ${textInvalid ? 'border-red-500' : 'border-[#EEEEEE]'}`}
                                    />
                                    <ErrorLines messages={rowErrors} />
                                  </td>
                                  <td>
                                    <button
                                      type="button"
                                      className={`${iconButtonClass} mt-1.5 hover:text-red-600`}
                                      onClick={() => setRows(language, rows.filter((item) => item.id !== row.id), at)}
                                      aria-label={t('texts.remove')}
                                      title={t('texts.remove')}
                                    >
                                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    )}
                    <ErrorLines messages={errorsOf(`texts.${language}`)} />
                    <button
                      type="button"
                      onClick={() => setRows(language, [...rows, newTextRow()])}
                      disabled={rows.length >= TEXTS_MAX}
                      className="mt-1 inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-semibold text-[#2137D6] bg-white border border-[#2137D6]/30 hover:bg-[#2137D6]/5 rounded-xl transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      <Plus className="w-4 h-4" aria-hidden="true" />
                      {t('texts.add')}
                    </button>
                  </div>
                );
              })}
            </div>
          </SettingsSection>

          {/* Advanced: protection timings and OTP */}
          <SettingsSection>
            <button
              type="button"
              aria-expanded={advancedOpen}
              aria-controls="app-config-advanced"
              onClick={() => setAdvancedOpen((open) => !open)}
              className="flex w-full items-center justify-between gap-4 text-start focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2137D6]/40 rounded-lg"
            >
              <span>
                <span className="block text-[15px] font-bold text-[#111827]">{t('advanced.title')}</span>
                <span className="block text-[13px] text-[#6B7280] mt-1">{t('advanced.description')}</span>
              </span>
              <ChevronDown className={`w-5 h-5 shrink-0 text-[#6B7280] transition-transform ${advancedOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>
            {advancedOpen && (
              <div id="app-config-advanced" className="space-y-6 mt-6">
                {numberField('protection.capture_check_seconds', t('advanced.captureCheck'), t('advanced.captureCheckHelp'))}
                {numberField('protection.app_scan_seconds', t('advanced.appScan'), t('advanced.appScanHelp'))}
                {numberField('protection.watermark_move_seconds', t('advanced.watermarkMove'), t('advanced.watermarkMoveHelp'))}
                {numberField('auth.otp_resend_seconds', t('advanced.otpResend'), t('advanced.otpResendHelp'))}
              </div>
            )}
          </SettingsSection>
        </>
      )}

      <div className="flex flex-wrap items-center justify-between gap-4 mt-2 pb-8">
        <button
          type="button"
          onClick={handleReset}
          disabled={busy || !form}
          className="px-5 py-2.5 text-[14px] font-semibold text-red-600 bg-white border border-red-200 hover:bg-red-50 rounded-xl transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {t('reset')}
        </button>
        <div className="flex gap-4">
          <button
            type="button"
            onClick={handleCancel}
            disabled={busy}
            className="px-5 py-2.5 text-[14px] font-semibold text-[#4B5563] bg-white border border-[#EEEEEE] hover:bg-[#F9FAFB] rounded-xl transition-colors hover:border-[#D1D5DB] disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {t('cancel')}
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={busy || !form}
            className="px-5 py-2.5 text-[14px] font-semibold text-white bg-[#2137D6] hover:bg-[#1C2EB8] rounded-xl transition-colors shadow-md shadow-[#2137D6]/20 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {save.isPending ? t('saving') : t('save')}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Number fields that live in the collapsed section: it opens when one of them has a problem. */
const NUMBER_FIELD_IS_ADVANCED: NumberField[] = [
  'protection.capture_check_seconds',
  'protection.app_scan_seconds',
  'protection.watermark_move_seconds',
  'auth.otp_resend_seconds',
];
