'use client';

import React, { useMemo, useState } from 'react';
import { useLocale } from 'next-intl';
import { AlertTriangle, Info, Link2, Trash2 } from 'lucide-react';
import type { PermissionCatalog } from '@/src/lib/api';

type Permission = PermissionCatalog['permissions'][number];

/** Adds every permission the given ones require, transitively. */
export function withRequirements(keys: Iterable<string>, catalog: PermissionCatalog): Set<string> {
  const byKey = new Map(catalog.permissions.map((p) => [p.key, p]));
  const result = new Set<string>();
  const stack = [...keys];
  while (stack.length) {
    const key = stack.pop()!;
    if (result.has(key)) continue;
    result.add(key);
    byKey.get(key)?.requires.forEach((r) => { if (!result.has(r)) stack.push(r); });
  }
  return result;
}

/** Every permission that (transitively) requires one of the given ones. */
export function dependentsOf(keys: Iterable<string>, catalog: PermissionCatalog): Set<string> {
  const result = new Set<string>(keys);
  let grew = true;
  while (grew) {
    grew = false;
    for (const p of catalog.permissions) {
      if (!result.has(p.key) && p.requires.some((r) => result.has(r))) { result.add(p.key); grew = true; }
    }
  }
  return result;
}

const isDelete = (key: string) => key.endsWith('.delete');

export function Switch({ checked, onChange, label, id, danger }: { checked: boolean; onChange: (value: boolean) => void; label: string; id?: string; danger?: boolean }) {
  return (
    <button id={id} type="button" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${checked ? (danger ? 'bg-rose-600' : 'bg-[#2137D6]') : 'bg-[#D1D5DB]'}`}>
      <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-[22px] rtl:-translate-x-[22px]' : 'translate-x-0.5 rtl:-translate-x-0.5'}`} />
    </button>
  );
}

/**
 * The owner's permission editor: every dashboard section with a switch per action (view, add,
 * edit, delete, ...). Turning an action on turns on what it needs (and says so); turning one off
 * turns off what depends on it (and says so).
 */
export default function PermissionMatrix({ catalog, value, onChange }: {
  catalog: PermissionCatalog;
  value: Set<string>;
  onChange: (next: Set<string>) => void;
}) {
  const ar = useLocale() === 'ar';
  const label = (l: { ar: string; en: string } | undefined) => (l ? (ar ? l.ar : l.en) || l.ar || l.en : '');
  const [note, setNote] = useState<{ tone: 'on' | 'off'; text: string } | null>(null);
  const byKey = useMemo(() => new Map(catalog.permissions.map((p) => [p.key, p])), [catalog]);
  const names = (keys: Iterable<string>) => [...keys].map((k) => label(byKey.get(k)?.label) || k).join(ar ? '، ' : ', ');
  const modules = catalog.modules ?? [];

  const turnOn = (keys: string[]) => {
    const next = withRequirements([...value, ...keys], catalog);
    const extra = [...next].filter((k) => !value.has(k) && !keys.includes(k));
    onChange(next);
    setNote(extra.length ? { tone: 'on', text: ar ? `اتشغّل معاها تلقائيًا لأنها لازمة عشان تشتغل: ${names(extra)}` : `Also turned on because it needs them: ${names(extra)}` } : null);
  };
  const turnOff = (keys: string[]) => {
    const removed = dependentsOf(keys.filter((k) => value.has(k)), catalog);
    const extra = [...removed].filter((k) => value.has(k) && !keys.includes(k));
    onChange(new Set([...value].filter((k) => !removed.has(k))));
    setNote(extra.length ? { tone: 'off', text: ar ? `اتقفل معاها كمان لأنه مايشتغلش من غيرها: ${names(extra)}` : `Also turned off because they don't work without it: ${names(extra)}` } : null);
  };

  return (
    <div className="space-y-3">
      <p className="flex items-start gap-2 text-[12px] leading-5 text-[#6B7280]">
        <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        {ar ? 'كل قسم متقسّم لعرض وإضافة وتعديل وحذف. أي صلاحية محتاجة صلاحية تانية عشان تشتغل بتتشغّل معاها تلقائيًا، وبيظهرلك تنبيه بيها. الحذف مقفول إلا لو شغّلته بنفسك.' : 'Each section is split into view, add, edit and delete. A permission that needs another turns it on with it, and you get a notice. Deleting stays off unless you turn it on.'}
      </p>
      {note && (
        <p role="status" className={`sticky top-0 z-10 flex items-start gap-2 rounded-xl px-3 py-2 text-[13px] shadow-sm ${note.tone === 'on' ? 'bg-amber-50 text-amber-800' : 'bg-rose-50 text-rose-800'}`}>
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{note.text}
        </p>
      )}
      {catalog.groups.map((group) => {
        const groupModules = modules.filter((m) => m.group === group.key);
        if (!groupModules.length) return null;
        return (
          <section key={group.key} className="space-y-2">
            <h4 className="px-1 text-[13px] font-bold text-[#6B7280]">{label(group.label)}</h4>
            {groupModules.map((module) => {
              const actions = catalog.permissions.filter((p) => p.module === module.key);
              if (!actions.length) return null;
              const on = actions.filter((p) => value.has(p.key)).length;
              return (
                <fieldset key={module.key} className="rounded-2xl border border-[#EEEEEE] p-4">
                  <legend className="sr-only">{label(module.label)}</legend>
                  <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p aria-hidden="true" className="text-[14px] font-bold text-[#111827]">{label(module.label)}</p>
                      {label(module.hint) && <p className="text-[12px] text-[#6B7280]">{label(module.hint)}</p>}
                    </div>
                    <div className="flex items-center gap-1">
                      <span className="text-[12px] text-[#6B7280]">{ar ? `${on} من ${actions.length}` : `${on} of ${actions.length}`}</span>
                      <button type="button" onClick={() => turnOn(actions.map((p) => p.key))} disabled={on === actions.length} className="rounded-lg px-2 py-1 text-[12px] font-semibold text-[#2137D6] hover:bg-[#F4F5FD] disabled:opacity-40">{ar ? 'الكل' : 'All'}</button>
                      <button type="button" onClick={() => turnOff(actions.map((p) => p.key))} disabled={on === 0} className="rounded-lg px-2 py-1 text-[12px] font-semibold text-[#6B7280] hover:bg-[#F3F4F6] disabled:opacity-40">{ar ? 'ولا حاجة' : 'None'}</button>
                    </div>
                  </div>
                  <ul className="divide-y divide-[#F3F4F6]">
                    {actions.map((permission: Permission) => {
                      const checked = value.has(permission.key);
                      const id = `perm-${permission.key.replace(/[^a-z0-9_-]/gi, '-')}`;
                      // Requirements from other sections are worth spelling out; this section's own "view" is obvious.
                      const needs = permission.requires.filter((r) => byKey.get(r)?.module !== module.key || !r.endsWith('.view'));
                      const missing = permission.requires.filter((r) => !value.has(r));
                      return (
                        <li key={permission.key} className="flex items-center justify-between gap-3 py-2">
                          <div className="min-w-0">
                            <label htmlFor={id} className="flex cursor-pointer items-center gap-1.5 text-[14px] text-[#111827]">
                              {isDelete(permission.key) && <Trash2 className="h-3.5 w-3.5 text-rose-600" aria-hidden="true" />}
                              {label(permission.action)}
                            </label>
                            {needs.length > 0 && (
                              <p className={`mt-0.5 flex items-center gap-1 text-[12px] ${!checked && missing.length ? 'text-amber-700' : 'text-[#6B7280]'}`}>
                                <Link2 className="h-3 w-3 shrink-0" />
                                {!checked && missing.length
                                  ? (ar ? `لازم تشغّل معاها: ${names(missing)}` : `Also needs: ${names(missing)}`)
                                  : (ar ? `بتحتاج: ${names(needs)}` : `Needs: ${names(needs)}`)}
                              </p>
                            )}
                          </div>
                          <Switch id={id} danger={isDelete(permission.key)} checked={checked} label={label(permission.label)}
                            onChange={(v) => (v ? turnOn([permission.key]) : turnOff([permission.key]))} />
                        </li>
                      );
                    })}
                  </ul>
                </fieldset>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}
