/** Forced app update settings, served by `GET /v1/app-update` and saved by `PUT /v1/app-update`. */

export const APP_UPDATE_PLATFORMS = ['android', 'huawei', 'ios'] as const;
export type AppUpdatePlatform = (typeof APP_UPDATE_PLATFORMS)[number];

export interface AppUpdatePlatformSettings {
  min_version: string | null;
  store_url: string;
  /** The minimum follows the version the store hands out (checked every 15 minutes). */
  auto?: boolean;
  /** Read-only: the last version read from the store, and when. */
  store_version?: string | null;
  store_checked_at?: string | null;
}

export interface AppUpdateSettings {
  enabled: boolean;
  platforms: Record<AppUpdatePlatform, AppUpdatePlatformSettings>;
  /** Read-only: an AppGallery Connect API client is saved (the secret is never sent back). */
  huawei_api_set?: boolean;
}

/** Sent only to save a new AppGallery Connect API client or remove the saved one. */
export interface AppUpdateHuaweiApi {
  huawei_client_id?: string;
  huawei_client_secret?: string;
  huawei_api_clear?: boolean;
}

/** Same rule as the backend: `1.0.3`, `1.0.10` or `1.0.3+12` (version, optional build number). */
const VERSION_PATTERN = /^\d{1,5}(\.\d{1,5}){0,3}(\+\d{1,9})?$/;

export function isValidAppVersion(value: string): boolean {
  const trimmed = value.trim();
  return trimmed === '' || VERSION_PATTERN.test(trimmed);
}

export function isValidStoreUrl(value: string): boolean {
  try {
    return new URL(value.trim()).protocol === 'https:';
  } catch {
    return false;
  }
}

/** Fields with a problem, as `platform.field`, so the form can mark them. */
export function appUpdateSettingsErrors(settings: AppUpdateSettings): string[] {
  return APP_UPDATE_PLATFORMS.flatMap((platform) => {
    const { min_version, store_url } = settings.platforms[platform];
    return [
      ...(isValidAppVersion(min_version ?? '') ? [] : [`${platform}.min_version`]),
      ...(isValidStoreUrl(store_url) ? [] : [`${platform}.store_url`]),
    ];
  });
}

/** The request body: trimmed, an empty minimum sent as null (no minimum for that store). */
export function appUpdateSettingsPayload(settings: AppUpdateSettings, huawei: AppUpdateHuaweiApi = {}): AppUpdateSettings & AppUpdateHuaweiApi {
  const platforms = Object.fromEntries(APP_UPDATE_PLATFORMS.map((platform) => {
    const minVersion = (settings.platforms[platform].min_version ?? '').trim();
    return [platform, {
      min_version: minVersion === '' ? null : minVersion,
      store_url: settings.platforms[platform].store_url.trim(),
      auto: settings.platforms[platform].auto === true,
    }];
  })) as AppUpdateSettings['platforms'];

  const clientId = (huawei.huawei_client_id ?? '').trim();
  const clientSecret = (huawei.huawei_client_secret ?? '').trim();
  return {
    enabled: settings.enabled,
    platforms,
    ...(clientId !== '' && clientSecret !== '' ? { huawei_client_id: clientId, huawei_client_secret: clientSecret } : {}),
    ...(huawei.huawei_api_clear ? { huawei_api_clear: true } : {}),
  };
}
