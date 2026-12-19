'use client';

import React from 'react';
import { useTranslations } from 'next-intl';
import SettingsCard from '@/components/settings/SettingsCard';
import { useCurrentUser } from '@/src/hooks/useAuth';
import { can, isSupervisor } from '@/src/lib/permissions';

export default function PlatformSettingsPage() {
  const t = useTranslations('header.titles');
  const tSettings = useTranslations('platformSettings');
  const { role, user } = useCurrentUser();
  const isInstructor = role === 'Instructor';
  const isOwner = role === 'Super Admin';

  const allSettingsCategories = [
    {
      icon: 'Settings' as const,
      titleKey: 'generalSettings',
      href: '/settings/general',
      adminOnly: true,
      permission: 'settings.general'
    },
    {
      icon: 'User' as const,
      titleKey: 'profile',
      href: '/settings/profile',
      adminOnly: false,
      soon: false,
      disabled: false
    },
    {
      icon: 'Palette' as const,
      titleKey: 'branding',
      href: '/settings/branding',
      adminOnly: true,
      permission: 'settings.branding'
    },
    {
      icon: 'FileText' as const,
      titleKey: 'termsPrivacy',
      href: '/settings/terms',
      adminOnly: true,
      permission: 'settings.legal'
    },
    {
      icon: 'Image' as const,
      titleKey: 'watermark',
      href: '/settings/watermark',
      adminOnly: true,
      permission: 'settings.watermark'
    },
    {
      icon: 'Smartphone' as const,
      titleKey: 'appUpdate',
      href: '/settings/app-update',
      adminOnly: true,
      ownerOnly: true
    },
    {
      // The owner's; a supervisor sees it only with its own permission.
      icon: 'Smartphone' as const,
      titleKey: 'appConfig',
      href: '/settings/app-config',
      adminOnly: true,
      permission: 'app_settings.manage'
    },
    {
      icon: 'CreditCard' as const,
      titleKey: 'landingPlans',
      href: '/settings/landing-plans',
      adminOnly: true,
      ownerOnly: true
    },
    {
      icon: 'ShieldCheck' as const,
      titleKey: 'featureControl',
      href: '/settings/features',
      adminOnly: true,
      permission: 'settings.features'
    },
    {
      icon: 'Settings' as const,
      titleKey: 'viewRule',
      href: '/settings/views',
      adminOnly: true,
      ownerOnly: true
    },
    {
      icon: 'User' as const,
      titleKey: 'testAccounts',
      href: '/settings/test-accounts',
      adminOnly: true,
      ownerOnly: true
    },
    {
      icon: 'Radio' as const,
      titleKey: 'liveLimit',
      href: '/settings/live',
      adminOnly: true,
      ownerOnly: true
    },
    {
      icon: 'HardDrive' as const,
      titleKey: 'backups',
      href: '/settings/backups',
      adminOnly: true,
      ownerOnly: true
    },
    {
      icon: 'ShieldCheck' as const,
      titleKey: 'permissionProfiles',
      href: '/settings/permission-profiles',
      adminOnly: true,
      ownerOnly: true
    }
  ];

  const settingsCategories = (isInstructor
    ? allSettingsCategories.filter(c => !c.adminOnly)
    : allSettingsCategories).filter(c => !('ownerOnly' in c && c.ownerOnly) || isOwner)
    // Admins see only the settings the owner gave them (the profile always).
    .filter(c => !isSupervisor(user) || !('permission' in c) || can(user, String(c.permission)));

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="mb-8">
        <h1 className="text-[22px] font-bold text-[#111827]">{t('platformSettings')}</h1>
        <p className="text-[14px] text-[#6B7280] mt-2">{tSettings('pageDescription')}</p>
      </div>

      {/* Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {settingsCategories.map((category, index) => (
          <SettingsCard
            key={index}
            icon={category.icon}
            title={tSettings(`${category.titleKey}.title`)}
            description={tSettings(`${category.titleKey}.description`)}
            href={category.href}
            soon={category.soon}
            disabled={category.disabled}
            soonLabel={tSettings('soon')}
          />
        ))}
      </div>
    </div>
  );
}
