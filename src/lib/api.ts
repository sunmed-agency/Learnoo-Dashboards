import Cookies from 'js-cookie';
import { getDeviceId } from './device-id';
import type {
  ApiResponse,
  ApiListResponse,
  PaginationMeta,
  ValidationError,
  // Auth types
  RegisterRequest,
  LoginRequest,
  ForgotPasswordRequest,
  ResetPasswordRequest,
  UpdateUserRequest,
  User,
  PersonalAccessToken,
  AuthMeta,
  // Center types
  Center,
  CreateCenterRequest,
  // Chapter types
  Chapter,
  CreateChapterRequest,
  UpdateChapterRequest,
  // Code types
  Code,
  CreateCodeRequest,
  ActivateCodeRequest,
  ActivateCodeResponse,
  // Course types
  Course,
  CreateCourseRequest,
  UpdateCourseRequest,
  // Department types
  Department,
  CreateDepartmentRequest,
  // Discussion types
  Discussion,
  CreateDiscussionRequest,
  // Faculty types
  Faculty,
  CreateFacultyRequest,
  // Language types
  Language,
  // Lecture types
  Lecture,
  CreateLectureRequest,
  // Level types
  Level,
  // Library types
  Library,
  CreateLibraryRequest,
  // Live Room types
  LiveRoom,
  CreateLiveRoomRequest,
  UpdateLiveRoomRequest,
  // Note types
  Note,
  CreateNoteRequest,
  // Post types
  Post,
  CreatePostRequest,
  // Social Link types
  SocialLink,
  CreateSocialLinkRequest,
  // Comment types
  Comment,
  CreateCommentRequest,
  // Quiz types
  Quiz,
  QuizListParams,
  CreateQuizRequest,
  QuizQuestion,
  CreateQuizQuestionRequest,
  QuizAttempt,
  StartQuizAttemptRequest,
  FinishQuizAttemptRequest,
  FinishQuizAttemptResponse,
  QuizAttemptListParams,
  QuizUserAnswer,
  CreateQuizUserAnswerRequest,
  UpdateQuizUserAnswerRequest,
  QuizAttemptResultResponse,
  // University types
  University,
  CreateUniversityRequest,
  // User Progress types
  UserProgress,
  // Student types
  Student,
  CreateStudentRequest,
  StudentStatus,
  // Dashboard types
  DashboardStats,
  ActivityData,
  RecentActivityItem,
  // Platform Feature types
  PlatformFeature,
  UpdatePlatformFeatureRequest,
  // App Version types
  AppVersion,
  CreateAppVersionRequest,
  StudentViewData,
  StudentQuestion,
} from '@/src/types';
import type { AppUpdateSettings } from './app-update-settings';
import type { AppConfig, AppConfigPayload } from './app-config';
import type { LandingPlans } from './landing-plans';
import type { SubscriptionRequest, SubscriptionRequestPage, SubscriptionRequestStatus } from './subscription-requests';
import type { EditedSnapshot, ExamActivitySnapshot, LiveSessionActivitySnapshot, NotificationActivity } from './staff-activity';
import type {
  StudentNotificationCountResponse,
  StudentNotificationListResponse,
} from '@/src/types/student-notification';

// ============================================
// Configuration
// ============================================

export const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'https://api.learnoo.app';

// ============================================
// Error Handling
// ============================================

export class ApiError extends Error {
  constructor(
    public status: number,
    public message: string,
    public errors?: Record<string, string[]>,
    public code?: string,
    public transferToken?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function isValidationError(error: unknown): error is ValidationError {
  return (
    typeof error === 'object' &&
    error !== null &&
    'errors' in error &&
    typeof (error as ValidationError).errors === 'object'
  );
}

export function getApiErrorMessage(error: unknown, fallback: string = 'Request failed'): string {
  if (error instanceof ApiError) {
    if (error.errors) {
      const validationMessages = Object.values(error.errors).flat().filter(Boolean);
      return validationMessages.length > 0 ? validationMessages.join(' | ') : error.message || fallback;
    }
    return error.message || fallback;
  }

  if (error instanceof Error) {
    return error.message || fallback;
  }

  return fallback;
}

// ============================================
// Request Helpers
// ============================================

function getAuthToken(): string | undefined {
  // Priority: permanent cookie → temporary sessionStorage (during phone verification flow)
  const cookieToken = Cookies.get('token');
  if (cookieToken) return cookieToken;
  if (typeof window !== 'undefined') {
    return sessionStorage.getItem('pending_auth_token') ?? undefined;
  }
  return undefined;
}

function buildUrl(path: string): string {
  const baseUrl = API_BASE_URL.endsWith('/') ? API_BASE_URL.slice(0, -1) : API_BASE_URL;
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  return `${baseUrl}${cleanPath}`;
}

/** Why the API ended a session → the reason /api/auth/session-end understands. */
export function sessionEndReason(code: unknown): 'inactive' | 'device-changed' | 'web-revoked' | 'app-only' | 'expired' {
  if (code === 'account_inactive') return 'inactive';
  if (code === 'device_session_revoked') return 'device-changed';
  if (code === 'web_session_revoked') return 'web-revoked';
  if (code === 'app_only_mode') return 'app-only';
  return 'expired';
}

async function handleResponse<T>(response: Response, skipAuthRedirect: boolean = false): Promise<T> {
  if (!response.ok) {
    const errorData = await response.json().catch(() => ({}));
    // Handle unauthorized errors - redirect to login (unless skipped)
    // "App only" (a student on the website) ends the website session too.
    const appOnly = response.status === 403 && errorData.code === 'app_only_mode';
    if ((response.status === 401 || appOnly) && !skipAuthRedirect) {
      if (typeof window !== 'undefined') {
        if (typeof document !== 'undefined') document.querySelectorAll<HTMLMediaElement>('video, audio').forEach(media => media.pause());
        window.location.replace(`/api/auth/session-end?reason=${sessionEndReason(errorData.code)}`);
      }
    }

    throw new ApiError(
      response.status,
      errorData.message || `HTTP ${response.status}: ${response.statusText}`,
      errorData.errors,
      errorData.code,
      errorData.transfer_token,
    );
  }

  // Handle 204 No Content
  if (response.status === 204) {
    return undefined as T;
  }

  return response.json();
}

function createHeaders(includeAuth: boolean = true, isMultipart: boolean = false): HeadersInit {
  const currentLocale = Cookies.get('locale') || 'ar';

  const headers: Record<string, string> = {
    Accept: 'application/json',
    lang: currentLocale,
  };

  if (typeof window !== 'undefined') {
    headers['X-Device-ID'] = getDeviceId();
  }

  if (!isMultipart) {
    headers['Content-Type'] = 'application/json';
  }

  if (includeAuth) {
    const token = getAuthToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
  }

  return headers;
}

// ============================================
// HTTP Methods
// ============================================

// ---------------------------------------------------------------------------
// Short-lived cache for the academic structure lists. Every dashboard page (and
// every course picker on it) loads the same universities, centers, departments,
// courses… again; within a minute they are served from memory, and requests made
// at the same time share one download. Any create/edit/delete through this
// client, or an explicit refetch(), empties the cache so nobody sees old data
// after their own change.
// ---------------------------------------------------------------------------
const CACHED_LIST_PATH = /^\/v1\/(university|faculty|center|department|course|lecture|chapter|note|feature)$/;
const LIST_CACHE_MS = 60_000;
const listCache = new Map<string, { at: number; promise: Promise<unknown> }>();

export function clearApiListCache(): void {
  listCache.clear();
}

async function get<T>(
  path: string,
  params?: Record<string, string | number | boolean | undefined>,
  skipAuthRedirect: boolean = false
): Promise<T> {
  const url = new URL(buildUrl(path));
  if (params) {
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null) {
        url.searchParams.append(key, String(value));
      }
    });
  }

  const load = async (): Promise<T> => {
    const response = await fetch(url.toString(), {
      method: 'GET',
      headers: createHeaders(),
    });

    return handleResponse<T>(response, skipAuthRedirect);
  };

  if (typeof window === 'undefined' || !CACHED_LIST_PATH.test(path)) {
    return load();
  }

  // Per user and language: the same list differs between accounts and locales.
  const key = `${getAuthToken() ?? ''}|${Cookies.get('locale') ?? ''}|${url.toString()}`;
  const cached = listCache.get(key);
  if (!cached || Date.now() - cached.at > LIST_CACHE_MS) {
    const promise = load();
    listCache.set(key, { at: Date.now(), promise });
    // A failed request is not kept: the next page asks again.
    promise.catch(() => { if (listCache.get(key)?.promise === promise) listCache.delete(key); });
    return structuredClone(await promise) as T;
  }

  // A copy, so a page that sorts or edits its list does not change it for the others.
  return structuredClone(await cached.promise) as T;
}

async function post<T>(
  path: string,
  data?: unknown,
  includeAuth: boolean = true,
  skipAuthRedirect: boolean = false,
  options?: { keepalive?: boolean }
): Promise<T> {
  clearApiListCache(); // a change: lists must be loaded again
  const response = await fetch(buildUrl(path), {
    method: 'POST',
    headers: createHeaders(includeAuth),
    body: data !== undefined && data !== null ? JSON.stringify(data) : undefined,
    keepalive: options?.keepalive,
  });

  return handleResponse<T>(response, skipAuthRedirect);
}

async function postMultipart<T>(path: string, formData: FormData, onProgress?: (progress: number) => void): Promise<T> {
  clearApiListCache(); // a change: lists must be loaded again
  // Use XMLHttpRequest for progress tracking, fallback to fetch if no progress callback
  if (onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      const url = buildUrl(path);
      const headers = createHeaders(true, true) as Record<string, string>;

      xhr.open('POST', url, true);
      xhr.timeout = 0;

      // Set headers
      Object.entries(headers).forEach(([key, value]) => {
        xhr.setRequestHeader(key, value);
      });

      // Track upload progress
      xhr.upload.addEventListener('progress', (event) => {
        if (event.lengthComputable) {
          const progress = Math.round((event.loaded / event.total) * 100);
          onProgress(progress);
        }
      });

      xhr.addEventListener('load', () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            const data = xhr.response ? JSON.parse(xhr.response) : undefined;
            resolve(data as T);
          } catch {
            resolve(undefined as T);
          }
        } else {
          try {
            const errorData = xhr.response ? JSON.parse(xhr.response) : {};
            reject(new ApiError(
              xhr.status,
              errorData.message || `HTTP ${xhr.status}: ${xhr.statusText}`,
              errorData.errors
            ));
          } catch {
            reject(new ApiError(xhr.status, `HTTP ${xhr.status}: ${xhr.statusText}`));
          }
        }
      });

      xhr.addEventListener('error', () => {
        reject(new ApiError(0, 'Network error occurred'));
      });

      xhr.send(formData);
    });
  }

  // Fallback to fetch if no progress callback
  const response = await fetch(buildUrl(path), {
    method: 'POST',
    headers: createHeaders(true, true),
    body: formData,
  });

  return handleResponse<T>(response);
}

async function put<T>(
  path: string,
  data?: unknown,
  isMultipart: boolean = false,
  options?: { keepalive?: boolean }
): Promise<T> {
  clearApiListCache(); // a change: lists must be loaded again
  const response = await fetch(buildUrl(path), {
    method: 'PUT',
    headers: createHeaders(true, isMultipart),
    body: data ? (isMultipart ? (data as FormData) : JSON.stringify(data)) : undefined,
    keepalive: options?.keepalive,
  });

  return handleResponse<T>(response);
}

async function putMultipart<T>(path: string, formData: FormData, onProgress?: (progress: number) => void): Promise<T> {
  clearApiListCache(); // a change: lists must be loaded again
  // Use XMLHttpRequest for progress tracking, fallback to fetch if no progress callback
  if (onProgress) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      const url = buildUrl(path);
      const headers = createHeaders(true, true) as Record<string, string>;

      xhr.open('PUT', url, true);
      xhr.timeout = 0;

      // Set headers
      Object.entries(headers).forEach(([key, value]) => {
        xhr.setRequestHeader(key, value);
      });

      // Track upload progress
      xhr.upload.addEventListener('progress', (event) => {
        if (event.lengthComputable) {
          const progress = Math.round((event.loaded / event.total) * 100);
          onProgress(progress);
        }
      });

      xhr.addEventListener('load', () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            const data = xhr.response ? JSON.parse(xhr.response) : undefined;
            resolve(data as T);
          } catch {
            resolve(undefined as T);
          }
        } else {
          try {
            const errorData = xhr.response ? JSON.parse(xhr.response) : {};
            reject(new ApiError(
              xhr.status,
              errorData.message || `HTTP ${xhr.status}: ${xhr.statusText}`,
              errorData.errors
            ));
          } catch {
            reject(new ApiError(xhr.status, `HTTP ${xhr.status}: ${xhr.statusText}`));
          }
        }
      });

      xhr.addEventListener('error', () => {
        reject(new ApiError(0, 'Network error occurred'));
      });

      xhr.send(formData);
    });
  }

  // Fallback to fetch if no progress callback
  return put<T>(path, formData, true);
}

async function patch<T>(
  path: string,
  data?: unknown,
  options?: { keepalive?: boolean }
): Promise<T> {
  clearApiListCache(); // a change: lists must be loaded again
  const response = await fetch(buildUrl(path), {
    method: 'PATCH',
    headers: createHeaders(),
    body: data !== undefined && data !== null ? JSON.stringify(data) : undefined,
    keepalive: options?.keepalive,
  });

  return handleResponse<T>(response);
}

async function del<T>(path: string, options?: { keepalive?: boolean }): Promise<T> {
  clearApiListCache(); // a change: lists must be loaded again
  const response = await fetch(buildUrl(path), {
    method: 'DELETE',
    headers: createHeaders(),
    keepalive: options?.keepalive,
  });

  return handleResponse<T>(response);
}

// ============================================
// FormData Builders
// ============================================

function buildFormData(data: Record<string, unknown>): FormData {
  const formData = new FormData();

  Object.entries(data).forEach(([key, value]) => {
    if (value === undefined || value === null) return;

    if (value instanceof File) {
      formData.append(key, value);
    } else if (Array.isArray(value)) {
      value.forEach((item, index) => {
        if (item instanceof File) {
          formData.append(`${key}[${index}]`, item);
        } else if (typeof item === 'boolean') {
          formData.append(`${key}[${index}]`, item ? '1' : '0');
        } else if (typeof item === 'number') {
          formData.append(`${key}[${index}]`, String(item));
        } else {
          formData.append(`${key}[]`, String(item));
        }
      });
    } else if (typeof value === 'boolean') {
      formData.append(key, value ? '1' : '0');
    } else if (typeof value === 'number') {
      // Don't convert to string for numeric fields that should remain as numbers
      // FormData always sends strings, but we send it as a string representation of the number
      // The backend should handle the conversion back to int
      formData.append(key, String(value));
    } else {
      formData.append(key, String(value));
    }
  });

  return formData;
}

// ============================================
// Auth API
// ============================================

export const authApi = {
  register: (data: RegisterRequest) =>
    post<ApiResponse<User> & { meta: AuthMeta }>('/v1/auth/register', data, false),

  login: (data: LoginRequest) =>
    post<ApiResponse<User> & { meta: AuthMeta }>('/v1/auth/login', data, false),

  /** Asks staff to move the account to this device: why, and a photo of the payment receipt. */
  requestDeviceTransfer: async (transferToken: string, reason: DeviceChangeReason, receipt: File) => {
    clearApiListCache();
    const form = new FormData();
    form.append('transfer_token', transferToken);
    form.append('reason', reason);
    form.append('receipt', receipt);
    const response = await fetch(buildUrl('/v1/auth/device-transfer'), { method: 'POST', headers: createHeaders(false, true), body: form });
    return handleResponse<{ message: string }>(response, true);
  },

  logout: () => post<undefined>('/v1/auth/logout'),

  me: () => get<ApiResponse<User>>('/v1/auth/me'),

  update: (data: UpdateUserRequest) =>
    put<ApiResponse<User>>('/v1/auth/update', data),

  /** Profile with a photo: multipart needs POST + _method=PUT (PHP does not parse multipart PUT bodies). */
  updateProfile: (formData: FormData) => {
    formData.set('_method', 'PUT');
    return postMultipart<ApiResponse<User>>('/v1/auth/update', formData);
  },

  changePassword: (data: { current_password: string; password: string; password_confirmation: string }) =>
    post<{ message: string }>('/v1/auth/change-password', data),

  forgotPassword: (data: ForgotPasswordRequest) =>
    post<ApiResponse<{ message: string }>>('/v1/auth/password/forgot', data, false),

  resetPassword: (data: ResetPasswordRequest) =>
    post<ApiResponse<{ message: string }>>('/v1/auth/password/reset', data, false),

  listTokens: () => get<ApiListResponse<PersonalAccessToken>>('/v1/auth/tokens'),

  revokeAllTokens: () => del<undefined>('/v1/auth/tokens'),

  revokeToken: (tokenId: number) =>
    del<undefined>(`/v1/auth/tokens/${tokenId}`),

  sendEmailVerification: () =>
    post<ApiResponse<{ message: string }>>('/v1/auth/email/verification-notification'),

  sendPhoneVerification: () =>
    post<{ message: string; code: string }>('/v1/auth/phone/verification-notification'),

  verifyPhone: (code: string) =>
    post<ApiResponse<{ message: string }>>('/v1/auth/phone/verify', { code }, true, true),

  deleteAccount: (code: string) =>
    fetch(buildUrl('/v1/auth/account'), {
      method: 'DELETE',
      headers: createHeaders(),
      body: JSON.stringify({ code }),
    }).then((response) => handleResponse<{ message: string; scheduled_for: string }>(response, true)),

  cancelAccountDeletion: () =>
    post<{ message: string }>('/v1/auth/account/restore', {}, true, true),

  verifyEmail: (code: string) =>
    post<ApiResponse<{ message: string }>>('/v1/auth/email/verify', { code }),
};

// ============================================
// Parent API
// ============================================

export const parentApi = {
  linkStudents: (codes: string[]) =>
    post<ApiResponse<{ message: string }>>('/v1/parent/students', { codes }, true),
  linkStudent: (student_code: string) =>
    post<ApiResponse<{ message: string; data: { id: number; name: string; relationship: string } }>>('/v1/parent/students', { student_code }, true),
  linkedStudents: () =>
    get<ApiResponse<any[]>>('/v1/parent/students'),
  studentDashboard: (id: string | number) =>
    get<ApiResponse<any>>(`/v1/parent/students/${id}/dashboard`),
  studentProgress: (id: string | number) =>
    get<ApiResponse<any>>(`/v1/parent/students/${id}/progress`),
  studentWeeklyStats: (id: string | number) =>
    get<ApiResponse<any>>(`/v1/parent/students/${id}/weekly-stats`),
  studentAlerts: (id: string | number) =>
    get<ApiResponse<any[]>>(`/v1/parent/students/${id}/alerts`),
  studentFeedback: (id: string | number) =>
    get<ApiResponse<any[]>>(`/v1/parent/students/${id}/feedback`),
  studentActivity: (id: string | number) =>
    get<ApiResponse<any[]>>(`/v1/parent/students/${id}/activity`),
};

// ============================================
// Centers API
// ============================================

export const centersApi = {
  list: () => get<ApiResponse<Center[]>>('/v1/center'),

  get: (id: number) => get<ApiResponse<Center>>(`/v1/center/${id}`),

  create: (data: CreateCenterRequest, onProgress?: (progress: number) => void) => {
    const formData = buildFormData(data as unknown as Record<string, unknown>);
    return postMultipart<ApiResponse<Center>>('/v1/center', formData, onProgress);
  },

  update: (id: number, data: Partial<CreateCenterRequest>, onProgress?: (progress: number) => void) => {
    const formData = buildFormData(data as unknown as Record<string, unknown>);
    return putMultipart<ApiResponse<Center>>(`/v1/center/${id}`, formData, onProgress);
  },

  delete: (id: number) => del<ApiResponse<Center>>(`/v1/center/${id}`),
};

// ============================================
// Chapters API
// ============================================

export interface LessonViewerRow {
  /** null when the student was found by search but never watched. */
  id: number | null;
  user: { id: string; first_name: string; last_name: string; email: string | null; phone?: string | null; student_code: string | null };
  created_at: string | null;
  updated_at?: string | null;
  count: number;
  /** Views staff added (or removed when negative) for this student. */
  extra_views?: number;
  /** This student's limit (chapter limit + extra_views); 0 = unlimited. */
  max_views?: number;
  remaining_views: number | null;
}
export interface LessonViewersResponse {
  data: LessonViewerRow[];
  /** The chapter limit before per-student extras; 0 = unlimited. */
  max_views: number;
  last_page: number;
}
export interface ViewAdjustResult { count: number; extra_views: number; max_views: number; remaining_views: number }

export const chaptersApi = {
  /** `search` matches any student's phone, name or code, watched or not. */
  viewers: (id: number, page = 1, search?: string) => get<LessonViewersResponse>(`/v1/chapter/${id}/viewers`, { page, search: search || undefined }),
  /** delta > 0 adds views for this student, < 0 removes; the limit never drops below 1. */
  adjustViews: (chapterId: number, studentId: string, delta: number, note?: string) =>
    post<{ data: ViewAdjustResult }>(`/v1/chapter/${chapterId}/viewers/${studentId}/adjust`, { delta, note: note || null }),
  // Light by default: tables and pickers, without each lesson's attachments, discussions and exams.
  list: (params?: { lecture_id?: number | string; course_id?: number | string; light?: number }) => get<ApiListResponse<Chapter>>('/v1/chapter', { light: 1, ...(params ?? {}) }),

  get: (id: number, options?: { skipAuthRedirect?: boolean }) =>
    get<ApiResponse<Chapter>>(`/v1/chapter/${id}`, undefined, options?.skipAuthRedirect ?? false),

  /** Registers one chapter view against the student's limit (POST /v1/chapter/:id/view). */
  recordView: (id: number) =>
    post<ApiResponse<Chapter>>(`/v1/chapter/${id}/view`, {}, true, true),
  /**
   * Watch-time heartbeat (POST /v1/chapter/:id/watch): video seconds played since the last one
   * (seeks excluded) + where the player is. The server counts the view from these.
   */
  watchHeartbeat: (id: number, body: { session_id: string; watched: number; position: number; duration?: number; agreed?: boolean; closing?: boolean }, keepalive = false) =>
    post<WatchHeartbeatResult>(`/v1/chapter/${id}/watch`, body, true, true, { keepalive }),
  /** Before playing: views left, the point (seconds) where the view counts, and where the student stopped. */
  watchState: (id: number) => get<WatchState>(`/v1/chapter/${id}/watch-state`),

  create: async (data: CreateChapterRequest, onProgress?: (progress: number) => void) => {
    await ensureVideoStorageHasRoom(data);
    const formData = buildFormData(data as unknown as Record<string, unknown>);
    return postMultipart<ApiResponse<Chapter>>('/v1/chapter', formData, onProgress);
  },

  update: async (id: number, data: UpdateChapterRequest, onProgress?: (progress: number) => void) => {
    await ensureVideoStorageHasRoom(data);
    const formData = buildFormData(data as unknown as Record<string, unknown>);
    return putMultipart<ApiResponse<Chapter>>(`/v1/chapter/${id}`, formData, onProgress);
  },

  delete: (id: number) => del<ApiResponse<Chapter>>(`/v1/chapter/${id}`),

  copy: (id: number, lectureId?: number) => post<ApiResponse<Chapter>>(`/v1/chapter/${id}/copy`, { lecture_id: lectureId }),

  /** Instructor/admin only — re-queues a failed or stuck video conversion. */
  retryConversion: (id: number) => post<ApiResponse<Chapter>>(`/v1/chapter/${id}/retry-conversion`, {}),
};

// ============================================
// Codes API
// ============================================

export const codesApi = {
  list: (params?: {
    search?: string;
    codeable_type?: string;
    codeable_id?: number | string;
    is_used?: boolean | number;
    per_page?: number;
    page?: number;
  }) => get<ApiListResponse<Code>>('/v1/code', params),

  get: (id: number) => get<ApiResponse<Code>>(`/v1/code/${id}`),

  create: (data: CreateCodeRequest) =>
    post<ApiListResponse<Code>>('/v1/code', data),

  update: (id: number, data: Partial<CreateCodeRequest>) =>
    put<ApiResponse<Code>>(`/v1/code/${id}`, data),

  delete: (id: number) => del<ApiResponse<Code>>(`/v1/code/${id}`),

  /** Deletes several codes in one request (at most 500 ids). */
  bulkDelete: (ids: number[]) =>
    post<{ deleted_ids: number[]; deleted_count: number }>('/v1/code/bulk-delete', { ids }),

  activate: (data: ActivateCodeRequest) =>
    post<ApiResponse<ActivateCodeResponse>>('/v1/code/activate', data),
};

// ============================================
// Shared codes: a group of subjects; each code opens any ONE subject of the group.
// ============================================

export interface CodeGroup {
  id: number;
  name: string;
  /** path: the subject's full tree path (University / Faculty / ... / Subject). */
  courses: { id: number; title: string; path: string }[];
  codes_count: number;
  used_count: number;
  created_by: string | null;
  created_at: string | null;
  /** Deleted from the list; its codes stay and still work. Only sent with withArchived. */
  archived?: boolean;
}

export interface CodeGroupCode {
  id: number;
  code: string;
  is_used: boolean;
  used_at: string | null;
  used_by: { id: string; name: string; phone: string | null } | null;
  opened_course: { id: number; title: string | null; path: string | null } | null;
  created_at: string | null;
}

export const codeGroupsApi = {
  /** withArchived also returns deleted groups (for the names of their codes). */
  list: (withArchived = false) => get<{ data: CodeGroup[] }>('/v1/code-groups', withArchived ? { with_archived: 1 } : undefined),
  create: (data: { name: string; course_ids: number[] }) => post<{ data: CodeGroup }>('/v1/code-groups', data),
  update: (id: number, data: { name: string; course_ids: number[] }) => put<{ data: CodeGroup }>(`/v1/code-groups/${id}`, data),
  delete: (id: number) => del<{ deleted_id: number }>(`/v1/code-groups/${id}`),
  codes: (id: number) => get<{ data: CodeGroupCode[] }>(`/v1/code-groups/${id}/codes`),
  generate: (id: number, count: number) =>
    post<{ data: { codes: string[] }; group: CodeGroup }>(`/v1/code-groups/${id}/codes`, { count }),
};

// ============================================
// Pre-activation API
// ============================================

export interface PreActivationUploadRequest {
  item_id: number;
  item_type: 'course' | 'chapter' | 'library' | 'category' | 'quiz';
  file: File;
}

/** Flat JSON body from `POST /v1/pre-activation/upload` (field names depend on backend). */
export interface PreActivationUploadResponse {
  message?: string;
  count?: number;
  activated?: number;
  pending?: number;
  skipped?: number;
  total_phones?: number;
}

export interface PreActivation {
  id: number;
  attributes: {
    item_id: number;
    item_type: string;
    phone: string;
    code: string;
    status: 'pending' | 'activated' | 'failed';
    student_id?: number;
    created_at: string;
  };
}

export const preActivationApi = {
  upload: async (data: PreActivationUploadRequest) => {
    let file = data.file;
    if (/\.xlsx?$/i.test(file.name)) {
      const XLSX = await import('xlsx');
      const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      file = new File([XLSX.utils.sheet_to_csv(workbook.Sheets[workbook.SheetNames[0]])], 'phones.csv', { type: 'text/csv' });
    }
    const formData = new FormData();
    formData.append('item_id', data.item_id.toString());
    formData.append('item_type', data.item_type);
    formData.append('file', file);
    return postMultipart<PreActivationUploadResponse>('/v1/pre-activation/upload', formData);
  },

  list: (itemId?: number, itemType?: string) =>
    get<ApiListResponse<PreActivation>>('/v1/pre-activation', itemId && itemType ? { item_id: itemId, item_type: itemType } : undefined),

  delete: (id: number) => del<ApiResponse<PreActivation>>(`/v1/pre-activation/${id}`),
};

// ============================================
// Courses API
// ============================================

export const coursesApi = {
  review: (id: number, approval: 0 | 1 | 2, reason?: string) =>
    patch<ApiResponse<Course>>(`/v1/course/${id}/approval`, { approval, reason }),
  /** Approve many courses at once; already-approved ones are skipped. */
  approveMany: (ids: number[]) =>
    post<{ approved: number }>('/v1/course/approval/bulk', { ids }),
  list: (params?: { category_id?: number; activated?: number; per_page?: number } | Record<string, string | number>) =>
    // Light by default (no lectures/lessons inside each course); `{ light: 0 }` for the full tree.
    get<ApiListResponse<Course>>('/v1/course', { light: 1, ...(params ?? {}) }),

  get: (id: number) => get<ApiResponse<Course>>(`/v1/course/${id}`),

  subscribers: (id: number, page = 1) => get<{ data: { id: string; first_name: string; last_name: string; phone: string }[]; last_page: number; total: number; pending_count: number }>(`/v1/course/${id}/subscribers`, { page }),
  removeSubscribers: (id: number, selection: { all: true } | { student_ids: string[] }) =>
    post<{ removed: number; pending_removed: number }>(`/v1/course/${id}/subscribers/remove`, selection),

  create: (data: CreateCourseRequest, onProgress?: (progress: number) => void) => {
    const formData = buildFormData(data as unknown as Record<string, unknown>);
    return postMultipart<ApiResponse<Course>>('/v1/course', formData, onProgress);
  },

  update: (id: number, data: UpdateCourseRequest, onProgress?: (progress: number) => void) => {
    const formData = buildFormData(data as unknown as Record<string, unknown>);
    return putMultipart<ApiResponse<Course>>(`/v1/course/${id}`, formData, onProgress);
  },

  delete: (id: number) => del<ApiResponse<Course>>(`/v1/course/${id}`),
};

// ============================================
// Departments API
// ============================================

export const departmentsApi = {
  list: () => get<ApiListResponse<Department>>('/v1/department').catch(async (error: unknown) => {
    if (!(error instanceof TypeError)) throw error;
    await new Promise(resolve => setTimeout(resolve, 1000));
    return get<ApiListResponse<Department>>('/v1/department');
  }),

  get: (id: number) => get<ApiResponse<Department>>(`/v1/department/${id}`),

  create: (data: CreateDepartmentRequest, onProgress?: (progress: number) => void) => {
    const formData = buildFormData(data as unknown as Record<string, unknown>);
    return postMultipart<ApiResponse<Department>>('/v1/department', formData, onProgress);
  },

  update: (id: number, data: Partial<CreateDepartmentRequest>, onProgress?: (progress: number) => void) => {
    const formData = buildFormData(data as unknown as Record<string, unknown>);
    return putMultipart<ApiResponse<Department>>(`/v1/department/${id}`, formData, onProgress);
  },

  delete: (id: number) => del<ApiResponse<Department>>(`/v1/department/${id}`),
};

/** Draft or active, for any folder of the academic plan. A draft folder is hidden from students with everything in it. */
export const categoryStatusApi = {
  set: (id: number | string, status: 'active' | 'inactive') => put<ApiResponse<Department>>(`/v1/category/${id}/status`, { status }),
};

// ============================================
// Discussions API
// ============================================

export const discussionsApi = {
  list: (params?: any) => get<ApiListResponse<Discussion>>('/v1/discussion', params),

  get: (id: number) => get<ApiResponse<Discussion>>(`/v1/discussion/${id}`),

  create: (data: CreateDiscussionRequest | FormData) => {
    if (data instanceof FormData) {
      return postMultipart<ApiResponse<Discussion>>('/v1/discussion', data);
    }
    return post<ApiResponse<Discussion>>('/v1/discussion', data);
  },

  update: (id: number, data: CreateDiscussionRequest) =>
    put<ApiResponse<Discussion>>(`/v1/discussion/${id}`, data),

  delete: (id: number) => del<ApiResponse<Discussion>>(`/v1/discussion/${id}`),

  /** Staff emoji reaction: a new emoji replaces theirs, the same one takes it off. */
  react: (id: number, emoji: string) =>
    post<{ data: { reactions: any[]; my_reaction: string | null } }>(`/v1/discussion/${id}/reaction`, { emoji }),
};

// ============================================
// Faculties API
// ============================================

export const facultiesApi = {
  list: () => get<ApiListResponse<Faculty>>('/v1/faculty'),

  get: (id: number) => get<ApiResponse<Faculty>>(`/v1/faculty/${id}`),

  create: (data: CreateFacultyRequest, onProgress?: (progress: number) => void) => {
    const formData = buildFormData(data as unknown as Record<string, unknown>);
    return postMultipart<ApiResponse<Faculty>>('/v1/faculty', formData, onProgress);
  },

  update: (id: number, data: Partial<CreateFacultyRequest>, onProgress?: (progress: number) => void) => {
    const formData = buildFormData(data as unknown as Record<string, unknown>);
    return putMultipart<ApiResponse<Faculty>>(`/v1/faculty/${id}`, formData, onProgress);
  },

  delete: (id: number) => del<ApiResponse<Faculty>>(`/v1/faculty/${id}`),
};

// ============================================
// Languages API
// ============================================

export const languagesApi = {
  list: () => get<ApiListResponse<Language>>('/v1/language'),

  get: (id: number) => get<ApiResponse<Language>>(`/v1/language/${id}`),
};

// ============================================
// Lectures API
// ============================================

export const lecturesApi = {
  // Light by default: the dashboard only lists lectures, it never reads the lessons inside.
  list: (params?: { course_id?: number | string; light?: number }) => get<ApiListResponse<Lecture>>('/v1/lecture', { light: 1, ...(params ?? {}) }),

  get: (id: number) => get<ApiResponse<Lecture>>(`/v1/lecture/${id}`),

  create: (data: CreateLectureRequest) => {
    const formData = buildFormData(data as unknown as Record<string, unknown>);
    return postMultipart<ApiResponse<Lecture>>('/v1/lecture', formData);
  },

  update: (id: number, data: Partial<CreateLectureRequest>) => {
    const formData = buildFormData(data as unknown as Record<string, unknown>);
    // POST + _method=PUT: PHP does not read files from a multipart PUT body (the lecture picture).
    formData.set('_method', 'PUT');
    return postMultipart<ApiResponse<Lecture>>(`/v1/lecture/${id}`, formData);
  },

  delete: (id: number) => del<ApiResponse<Lecture>>(`/v1/lecture/${id}`),
};

// ============================================
// Lecture Analytics API
// ============================================

export const lectureAnalyticsApi = {
  list: (lectureId: number) => get<ApiResponse<StudentViewData[]>>(`/v1/lecture/${lectureId}/analytics`),
};

// ============================================
// Lecture Questions API
// ============================================

export const lectureQuestionsApi = {
  list: (lectureId: number) => get<ApiResponse<StudentQuestion[]>>(`/v1/lecture/${lectureId}/questions`),

  reply: (questionId: number, reply: string) =>
    post<ApiResponse<StudentQuestion>>(`/v1/lecture/question/${questionId}/reply`, { reply }),

  delete: (questionId: number) =>
    del<ApiResponse<void>>(`/v1/lecture/question/${questionId}`),
};

// ============================================
// Levels API
// ============================================

export const levelsApi = {
  list: () => get<ApiListResponse<Level>>('/v1/level'),

  get: (id: number) => get<ApiResponse<Level>>(`/v1/level/${id}`),

  create: (data: { name: string; description: string }) =>
    post<ApiResponse<Level>>('/v1/level', data),

  update: (id: number, data: { name: string; description: string }) =>
    put<ApiResponse<Level>>(`/v1/level/${id}`, data),

  delete: (id: number) => del<ApiResponse<Level>>(`/v1/level/${id}`),
};

// ============================================
// Libraries API
// ============================================

export const librariesApi = {
  list: (params?: { course_id?: number | string }) =>
    get<ApiListResponse<Library>>('/v1/library', params),

  get: (id: number) => get<ApiResponse<Library>>(`/v1/library/${id}`),

  create: (data: CreateLibraryRequest, onProgress?: (progress: number) => void) => {
    const formData = buildFormData(data as unknown as Record<string, unknown>);
    return postMultipart<ApiResponse<Library>>('/v1/library', formData, onProgress);
  },

  update: (id: number, data: Partial<CreateLibraryRequest>, onProgress?: (progress: number) => void) => {
    const formData = buildFormData(data as unknown as Record<string, unknown>);
    return putMultipart<ApiResponse<Library>>(`/v1/library/${id}`, formData, onProgress);
  },

  delete: (id: number) => del<ApiResponse<Library>>(`/v1/library/${id}`),
};

// ============================================
// Live Rooms API
// ============================================

export const liveRoomsApi = {
  list: (params?: { page?: number; search?: string; per_page?: number }) => get<ApiListResponse<LiveRoom>>('/v1/live-room', params),

  get: (id: number) => get<ApiResponse<LiveRoom>>(`/v1/live-room/${id}`),

  create: (data: CreateLiveRoomRequest) =>
    post<ApiResponse<LiveRoom>>('/v1/live-room', data),

  update: (id: number, data: UpdateLiveRoomRequest) =>
    put<ApiResponse<LiveRoom>>(`/v1/live-room/${id}`, data),

  delete: (id: number) => del<ApiResponse<LiveRoom>>(`/v1/live-room/${id}`),

  /** The only way into a live session: the LiveKit server, a token and the session rules. */
  join: (id: number | string, breakout?: number | null) =>
    post<{ data: LiveJoin }>(`/v1/live-room/${id}/join`, breakout ? { breakout } : undefined),

  // Inside a LiveKit session: the host controls and what students read.
  start: (id: number | string) => post<{ data: LiveState }>(`/v1/live-room/${id}/start`),
  end: (id: number | string) => post<{ data: LiveState }>(`/v1/live-room/${id}/end`),
  settings: (id: number | string, data: { enable_chat?: boolean; waiting_room?: boolean }) =>
    post<{ data: LiveState }>(`/v1/live-room/${id}/settings`, data),
  speak: (id: number | string, userId: string, allow: boolean) =>
    post<{ data: unknown }>(`/v1/live-room/${id}/participants/${userId}/speak`, { allow }),
  admit: (id: number | string, userId: string) => post<{ data: unknown }>(`/v1/live-room/${id}/participants/${userId}/admit`),
  admitAll: (id: number | string) => post<{ data: unknown }>(`/v1/live-room/${id}/admit-all`),
  muteAll: (id: number | string) => post<{ data: unknown }>(`/v1/live-room/${id}/mute-all`),
  removeParticipant: (id: number | string, userId: string, block = true) =>
    post<{ data: unknown }>(`/v1/live-room/${id}/participants/${userId}/remove`, { block }),
  recordingStart: (id: number | string) => post<{ data: LiveState }>(`/v1/live-room/${id}/recording/start`),
  /** `pause`: keep what was recorded and wait for the rest; without it the recording is final. */
  recordingStop: (id: number | string, pause = false) => post<{ data: LiveState }>(`/v1/live-room/${id}/recording/stop`, { pause }),
  attendance: (id: number | string) => get<{ data: LiveAttendanceRow[] }>(`/v1/live-room/${id}/attendance`),
  polls: (id: number | string) => get<{ data: LivePoll[] }>(`/v1/live-room/${id}/polls`),
  pollCreate: (id: number | string, question: string, options: string[]) =>
    post<{ data: LivePoll }>(`/v1/live-room/${id}/polls`, { question, options }),
  pollClose: (id: number | string, pollId: number) => post<{ data: LivePoll }>(`/v1/live-room/${id}/polls/${pollId}/close`),
  pollAnswer: (id: number | string, pollId: number, option: number) =>
    post<{ data: LivePoll }>(`/v1/live-room/${id}/polls/${pollId}/answer`, { option }),
  breakoutsOpen: (id: number | string, rooms: { name: string; user_ids: string[] }[]) =>
    post<{ data: LiveState }>(`/v1/live-room/${id}/breakouts`, { rooms }),
  breakoutsClose: (id: number | string) => del<{ data: LiveState }>(`/v1/live-room/${id}/breakouts`),
  myBreakout: (id: number | string) => get<{ data: { number: number; name: string } | null }>(`/v1/live-room/${id}/breakout`),
  recordings: (id: number | string) => get<{ data: LiveRecording[] }>(`/v1/live-room/${id}/recordings`),
  /** Show or hide a recording in the session's lesson video (staff). */
  recordingPublish: (id: number | string, recordingId: number, published: boolean) =>
    post<{ data: unknown }>(`/v1/live-room/${id}/recordings/${recordingId}/publish`, { published }),
};

/** What the join endpoint hands out: where the LiveKit room is and what this person may do there. */
export interface LiveJoin {
  provider: 'livekit';
  room: string;
  moderator: boolean;
  enable_chat: boolean;
  url: string;
  token: string;
  identity: string;
  name: string;
  role: 'host' | 'student';
  waiting?: boolean;
  can_speak?: boolean;
  breakout?: number | null;
  waiting_room?: boolean;
  started?: boolean;
  watermark?: string | null;
}

export interface LiveState {
  started: boolean;
  ended: boolean;
  enable_chat: boolean;
  waiting_room: boolean;
  recording: boolean;
  recording_paused?: boolean;
  breakouts: { number: number; name: string; user_ids: string[] }[];
}

export interface LiveAttendanceRow {
  user_id: string; name: string; phone: string | null; student_code: string | null; host: boolean;
  first_joined_at: string | null; last_left_at: string | null; joins: number; seconds: number;
  in_room: boolean; blocked: boolean; can_speak: boolean; admitted: boolean;
}

export interface LivePoll {
  id: number; question: string; options: string[]; is_open: boolean; my_answer: number | null;
  counts: number[] | null; total: number | null; created_at: string | null;
}

export interface LiveRecording {
  id: number; status: string; published: boolean; started_at: string | null; duration_seconds: number | null; size: number | null;
  /** Staff only: a short-lived link to play it. */
  url?: string | null;
}

// ============================================
// Notes API
// ============================================

export const notesApi = {
  list: () => get<ApiListResponse<Note>>('/v1/note'),

  get: (id: number) => get<ApiResponse<Note>>(`/v1/note/${id}`),

  create: (data: CreateNoteRequest) => {
    // Use FormData for file uploads, JSON otherwise
    if (data.attachment) {
      const formData = new FormData();
      formData.append('title', data.title);
      formData.append('type', data.type);
      formData.append('content', data.content || '');
      if (data.linked_lecture) {
        formData.append('linked_lecture', data.linked_lecture);
      }
      // Don't send is_publish in FormData - use query parameter instead
      // FormData converts bool to string which causes backend type error
      formData.append('attachment', data.attachment);
      // Send course_id and is_publish as query parameters to avoid FormData string conversion
      const params = new URLSearchParams();
      if (data.course_id) params.append('course_id', String(data.course_id));
      if (data.is_publish !== undefined) params.append('is_publish', data.is_publish ? '1' : '0');
      const url = `/v1/note${params.toString() ? '?' + params.toString() : ''}`;
      return postMultipart<ApiResponse<Note>>(url, formData);
    }
    return post<ApiResponse<Note>>('/v1/note', data);
  },

  update: (id: number, data: Partial<CreateNoteRequest>) => {
    // Use FormData for file uploads, JSON otherwise
    if (data.attachment) {
      const formData = new FormData();
      if (data.title) formData.append('title', data.title);
      if (data.type) formData.append('type', data.type);
      if (data.content !== undefined) formData.append('content', data.content);
      if (data.course_id !== undefined) formData.append('course_id', String(data.course_id));
      if (data.is_publish !== undefined) formData.append('is_publish', data.is_publish ? '1' : '0');
      if (data.remove_attachment !== undefined) formData.append('remove_attachment', data.remove_attachment ? '1' : '0');
      if (data.linked_lecture !== undefined) formData.append('linked_lecture', data.linked_lecture);
      formData.append('attachment', data.attachment);
      formData.append('_method', 'PUT');
      return postMultipart<ApiResponse<Note>>(`/v1/note/${id}`, formData);
    }
    return put<ApiResponse<Note>>(`/v1/note/${id}`, data);
  },

  delete: (id: number) => del<ApiResponse<Note>>(`/v1/note/${id}`),
};

// ============================================
// Posts API
// ============================================

export const postsApi = {
  list: (params?: { course_id?: number | string }) =>
    get<ApiListResponse<Post>>('/v1/post', params),

  get: (id: number) => get<ApiResponse<Post>>(`/v1/post/${id}`),

  create: (data: CreatePostRequest) => {
    const formData = buildFormData(data as unknown as Record<string, unknown>);
    return postMultipart<ApiResponse<Post>>('/v1/post', formData);
  },

  update: (id: number, data: Partial<CreatePostRequest>) => {
    const formData = buildFormData(data as unknown as Record<string, unknown>);
    return putMultipart<ApiResponse<Post>>(`/v1/post/${id}`, formData);
  },

  delete: (id: number) => del<ApiResponse<Post>>(`/v1/post/${id}`),

  /** POST `/v1/post/{post_id}/react` — body `{ type: string }` per API. */
  react: (postId: number | string, data: { type: string }) =>
    post<ApiResponse<Post>>(`/v1/post/${postId}/react`, data),
};

// ============================================
// Comments API (uses same endpoint as posts with parent_id)
// ============================================

export const commentsApi = {
  list: (parentId: number) => get<ApiListResponse<Comment>>('/v1/post', { parent_id: parentId }),

  /** POST `/v1/post` — reply/comment on a parent post (JSON body). */
  create: (parentId: number, data: CreateCommentRequest) => {
    const content = (data.content ?? '').trim();
    if (!content) {
      return Promise.reject(new ApiError(400, 'Content is required'));
    }
    const title = (data.title?.trim() || content.slice(0, 200)) || '—';
    const body: {
      parent_id: number;
      content: string;
      title: string;
      status: 'draft' | 'published';
      type: 'post' | 'question' | 'summary';
      tags?: string[];
    } = {
      parent_id: parentId,
      content,
      title,
      status: data.status ?? 'published',
      type: data.type ?? 'post',
    };
    if (data.tags && data.tags.length > 0) {
      body.tags = data.tags;
    }
    return post<ApiResponse<Comment>>('/v1/post', body);
  },

  delete: (commentId: number) =>
    del<ApiResponse<Comment>>(`/v1/post/${commentId}`),
};

// ============================================
// Quizzes API
// ============================================

export const quizzesApi = {
  list: (params?: QuizListParams) => get<ApiListResponse<Quiz>>('v1/quiz', params
    ? { page: params.page, title: params.title }
    : undefined),

  get: (id: number) => get<ApiResponse<Quiz>>(`v1/quiz/${id}`),

  create: (data: CreateQuizRequest | FormData) => {
    if (data instanceof FormData) {
      return postMultipart<ApiResponse<Quiz>>('/v1/quiz', data);
    }
    return post<ApiResponse<Quiz>>('/v1/quiz', data);
  },

  update: (id: number, data: Partial<CreateQuizRequest> | FormData) => {
    if (data instanceof FormData) {
      return putMultipart<ApiResponse<Quiz>>(`v1/quiz/${id}`, data);
    }
    return put<ApiResponse<Quiz>>(`v1/quiz/${id}`, data);
  },

  delete: (id: number) => del<void>(`v1/quiz/${id}`),

  /** A full server-side copy (questions, options, feedback and every image). */
  copy: (id: number) => post<ApiResponse<Quiz>>(`/v1/quiz/${id}/copy`, {}),
};

// ============================================
// Quiz Questions API
// ============================================

export const quizQuestionsApi = {
  list: () => get<ApiListResponse<QuizQuestion>>('/v1/quiz-question'),

  get: (id: number) => get<ApiResponse<QuizQuestion>>(`/v1/quiz-question/${id}`),

  create: (data: CreateQuizQuestionRequest) =>
    post<ApiResponse<QuizQuestion>>('/v1/quiz-question', data),

  update: (id: number, data: Partial<CreateQuizQuestionRequest>) =>
    put<ApiResponse<QuizQuestion>>(`/v1/quiz-question/${id}`, data),

  delete: (id: number) => del<ApiResponse<QuizQuestion>>(`/v1/quiz-question/${id}`),
};

// ============================================
// Quiz Attempts API
// ============================================

export const quizAttemptsApi = {
  list: (params?: QuizAttemptListParams) => {
    const query: Record<string, string | number | undefined> = {};
    if (params?.quiz_id !== undefined) query.quiz_id = params.quiz_id;
    if (params?.user_id !== undefined) query.user_id = params.user_id;
    if (params?.page !== undefined) query.page = params.page;
    if (params?.search !== undefined && params.search.trim() !== '') query.search = params.search.trim();
    const hasQuery = Object.keys(query).length > 0;
    return get<ApiListResponse<QuizAttempt>>(
      '/v1/quiz-attempt',
      hasQuery ? query : undefined,
    );
  },

  get: (id: number) => get<ApiResponse<QuizAttempt>>(`/v1/quiz-attempt/${id}`),

  /** `skipAuthRedirect`: business-rule 403 (e.g. max attempts) must not clear session like auth 403. */
  start: (data: StartQuizAttemptRequest) =>
    post<ApiResponse<QuizAttempt>>('/v1/quiz-attempt', data, true, true),

  submit: (id: number | string, data: FinishQuizAttemptRequest, options?: { keepalive?: boolean }) =>
    put<FinishQuizAttemptResponse>(`/v1/quiz-attempt/${id}`, data, false, options),
};

// ============================================
// Quiz User Answer API (per-answer persistence)
// ============================================

export const quizUserAnswerApi = {
  /** Create the answer row for a (quiz_attempt_id, quiz_question_id) pair. */
  create: (data: CreateQuizUserAnswerRequest) =>
    post<ApiResponse<QuizUserAnswer>>('/v1/quiz-user-answer', data),

  /** Update an existing answer row (text changes, multi-select toggles, etc.). */
  update: (id: number | string, data: UpdateQuizUserAnswerRequest) =>
    put<ApiResponse<QuizUserAnswer>>(`/v1/quiz-user-answer/${id}`, data),
};

// ============================================
// Quiz Attempt Result API (admin/doctor review)
// ============================================

export const quizAttemptResultApi = {
  /** `GET /v1/quiz-attempts/{id}/result` — full review payload for a single attempt. */
  result: (id: number | string) =>
    get<QuizAttemptResultResponse>(`/v1/quiz-attempts/${id}/result`),

  /** Staff mark a written answer (out of the question's marks) with an optional comment for the student. */
  grade: (answerId: number | string, score: number, feedback?: string) =>
    post<{ answer: unknown }>(`/v1/quiz-user-answer/${answerId}/grade`, { score, feedback: feedback ?? null }),
};

// ============================================
// Universities API
// ============================================

export const universitiesApi = {
  list: () => get<ApiListResponse<University>>('/v1/university'),

  get: (id: number) => get<ApiResponse<University>>(`/v1/university/${id}`),

  create: (data: CreateUniversityRequest, onProgress?: (progress: number) => void) => {
    const formData = buildFormData(data as unknown as Record<string, unknown>);
    return postMultipart<ApiResponse<University>>('/v1/university', formData, onProgress);
  },

  update: (id: number, data: Partial<CreateUniversityRequest>, onProgress?: (progress: number) => void) => {
    const formData = buildFormData(data as unknown as Record<string, unknown>);
    return putMultipart<ApiResponse<University>>(`/v1/university/${id}`, formData, onProgress);
  },

  delete: (id: number) => del<void>(`/v1/university/${id}`),
};

// ============================================
// User Progress API
// ============================================

export const userProgressApi = {
  list: () => get<ApiListResponse<UserProgress>>('/v1/user-progress'),

  get: (id: number) => get<ApiResponse<UserProgress>>(`/v1/user-progress/${id}`),

  update: (id: number, data: { progress_percentage: number; is_completed: boolean }) =>
    put<ApiResponse<UserProgress>>(`/v1/user-progress/${id}`, data),
};

// ============================================
// Students API
// ============================================

export const studentsApi = {
  list: (params?: {
    search?: string;
    status?: StudentStatus;
    university_id?: number | string;
    faculty_id?: number | string;
    center_id?: number | string;
    per_page?: number;
    page?: number;
    role?: number;
  }) => get<Omit<ApiListResponse<Student>, 'meta'> & { meta?: Partial<PaginationMeta> }>('/v1/student', { ...params, role: 0 }),

  get: (id: string) => get<ApiResponse<Student>>(`/v1/student/${id}`),

  create: (data: CreateStudentRequest, onProgress?: (progress: number) => void) => {
    const formData = buildFormData(data as unknown as Record<string, unknown>);
    return postMultipart<ApiResponse<Student>>('/v1/student', formData, onProgress);
  },

  update: (id: string, data: Partial<CreateStudentRequest>, onProgress?: (progress: number) => void) => {
    const formData = buildFormData(data as unknown as Record<string, unknown>);
    if (data.course_ids?.length === 0) formData.append('course_ids', '');
    return putMultipart<ApiResponse<Student>>(`/v1/student/${id}`, formData, onProgress);
  },

  delete: (id: string) => del<ApiResponse<Student>>(`/v1/student/${id}`),


  removeActivation: (studentId: string | number, data: { item_id: number; item_type: string }) =>
    post<ApiResponse<void>>(`/v1/student/${studentId}/remove-activation`, data),
};

// ============================================
// Instructors API (uses students endpoint with role filter)
// ============================================

export const instructorsApi = {
  list: (params?: {
    search?: string;
    university_id?: number | string;
    faculty_id?: number | string;
    center_id?: number | string;
    per_page?: number;
    page?: number;
    role?: number;
  }) => get<ApiListResponse<Student>>('/v1/student', { ...params, role: 1 }),

  get: (id: string) => get<ApiResponse<Student>>(`/v1/student/${id}`),

  create: (data: CreateStudentRequest, onProgress?: (progress: number) => void) => {
    const formData = buildFormData({ ...data, role: 1 } as unknown as Record<string, unknown>);
    return postMultipart<ApiResponse<Student>>('/v1/student', formData, onProgress);
  },

  update: (id: string, data: Partial<CreateStudentRequest>, onProgress?: (progress: number) => void) => {
    const formData = buildFormData(data as unknown as Record<string, unknown>);
    return putMultipart<ApiResponse<Student>>(`/v1/student/${id}`, formData, onProgress);
  },

  delete: (id: string) => del<ApiResponse<Student>>(`/v1/student/${id}`),

  resetPassword: (id: string, password: string) => {
    const formData = new FormData();
    formData.append('password', password);
    return putMultipart<ApiResponse<Student>>(`/v1/student/${id}`, formData);
  },
};

// ============================================
// Social Links API
// ============================================

export const socialLinksApi = {
  list: (params?: { course_id?: number | string }) =>
    get<ApiListResponse<SocialLink>>('/v1/social-link', params),

  get: (id: number) => get<ApiResponse<SocialLink>>(`/v1/social-link/${id}`),

  create: (data: CreateSocialLinkRequest) => {
    const formData = buildFormData(data as unknown as Record<string, unknown>);
    return postMultipart<ApiResponse<SocialLink>>('/v1/social-link', formData);
  },

  update: (id: number, data: Partial<CreateSocialLinkRequest>) => {
    const formData = buildFormData(data as unknown as Record<string, unknown>);
    return putMultipart<ApiResponse<SocialLink>>(`/v1/social-link/${id}`, formData);
  },

  delete: (id: number) =>
    del<ApiResponse<SocialLink>>(`/v1/social-link/${id}`),
};

// ============================================
// Search API
// ============================================

export const searchApi = {
  search: (q: string, type?: string) =>
    get<ApiListResponse<{ id: string; type: string; title: string }>>('/v1/search', { q, type }),
};

// ============================================
// Student notifications API
// ============================================

/**
 * Student notifications. Same endpoints the mobile app calls
 * (`lib/core/network/api_constants.dart`), so both clients stay in sync.
 *
 * The staff/platform screens use `notificationsApi` further down instead: it
 * speaks the same endpoints but types the payload as `PlatformNotification`
 * and adds the admin-only `send`.
 */
/** The student's enrolled courses with their `social-links` (the header's "subject links"). */
export const studentSubjectLinksApi = {
  courses: () => get<{ data?: Course[] }>('/v1/course', { activated: 1, light: 1 }),
};

export const studentNotificationsApi = {
  list: (params?: { page?: number }) =>
    get<StudentNotificationListResponse>('/v1/notifications', params),

  listUnread: (params?: { page?: number }) =>
    get<StudentNotificationListResponse>('/v1/notifications/unread', params),

  unreadCount: () => get<StudentNotificationCountResponse>('/v1/notifications/count'),

  markAsRead: (id: string) =>
    patch<{ message?: string }>(`/v1/notifications/${encodeURIComponent(id)}/read`),

  markAllAsRead: () => patch<{ message?: string }>('/v1/notifications/read-all'),

  delete: (id: string) =>
    del<{ message?: string }>(`/v1/notifications/${encodeURIComponent(id)}`),
};

// ============================================
// Dashboard API (Mock endpoints for now)
// ============================================

export const dashboardApi = {
  getStats: () => get<ApiResponse<DashboardStats>>('/v1/dashboard/stats'),

  getActivity: (params?: { period?: string }) =>
    get<ApiResponse<ActivityData>>('/v1/dashboard/activity-revenue', params),

  getEngagement: (params?: { period?: string }) =>
    get<ApiResponse<ActivityData>>('/v1/dashboard/course-engagement', params),

  getRecentActivity: (params?: { limit?: number }) =>
    get<ApiResponse<RecentActivityItem[]>>('/v1/dashboard/recent-activity', params),
};

// ============================================
// Instructor Dashboard API
// ============================================

export const instructorDashboardApi = {
  getHeader: () => get<ApiResponse<any>>('v1/instructor/dashboard/header'),

  getStats: () => get<ApiResponse<any>>('v1/instructor/dashboard/stats'),

  getStudentGrowth: (params?: { period?: string }) =>
    get<ApiResponse<any>>('v1/instructor/dashboard/student-growth', params),

  getCourseActivity: () => get<ApiResponse<any>>('v1/instructor/dashboard/course-activity'),

  getRecentActivity: () => get<ApiResponse<any[]>>('v1/instructor/dashboard/recent-activity'),

  getUpcomingLiveClasses: () => get<ApiResponse<any[]>>('v1/instructor/dashboard/upcoming-live-classes'),

  getStudentsNeedingAttention: () => get<ApiResponse<any[]>>('v1/instructor/dashboard/students-needing-attention'),

  getPendingQuestions: () => get<ApiResponse<any>>('v1/instructor/dashboard/pending-questions'),

  getRecentEnrollments: () => get<ApiResponse<any[]>>('v1/instructor/dashboard/recent-enrollments'),

  getRevenue: () => get<ApiResponse<any>>('v1/instructor/dashboard/revenue'),
};

// ============================================
// Platform Feature API (General Settings)
// ============================================

export const platformFeatureApi = {
  /** Skip auth redirect on failure so student pages (e.g. watch) are not logged out if /v1/feature is restricted. */
  get: () => get<ApiResponse<PlatformFeature[]>>('/v1/feature', undefined, true),

  storeOrUpdate: (data: UpdatePlatformFeatureRequest) =>
    post<ApiResponse<PlatformFeature>>('/v1/feature/store-or-update', data),

  storeOrUpdateFile: (key: string, file: File) => {
    const formData = new FormData();
    formData.append('key', key);
    formData.append('value', file);
    return postMultipart<ApiResponse<PlatformFeature[]>>('/v1/feature/store-or-update', formData);
  },

  /** Signs every student out of the website; students in the app stay signed in. */
  revokeWebSessions: () => post<{ message: string; data: { revoked_at: number } }>('/v1/owner/web-sessions/revoke', {}),
};


// ============================================
// Forced app update (minimum app version per store)
// ============================================

export const appUpdateApi = {
  get: () => get<{ data: AppUpdateSettings }>('/v1/app-update'),
  update: (data: AppUpdateSettings) => put<{ data: AppUpdateSettings }>('/v1/app-update', data),
};

// ============================================
// App config (what the mobile app reads at start)
// ============================================

export const appConfigApi = {
  get: () => get<{ data: AppConfig }>('/v1/app-config'),
  /** An empty object puts everything back to the defaults. */
  update: (data: AppConfigPayload | Record<string, never>) => put<{ data: AppConfig }>('/v1/app-config', data),
};

// ============================================
// learnoo landing page plans (public read, admin write)
// ============================================

export const landingPlansApi = {
  get: () => get<{ data: LandingPlans }>('/v1/landing-plans'),
  update: (data: LandingPlans) => put<{ data: LandingPlans }>('/v1/landing-plans', data),
};

// ============================================
// Lecturer join requests from the landing page (owner only)
// ============================================

export const subscriptionRequestsApi = {
  list: (params: { status?: SubscriptionRequestStatus; search?: string; page?: number }) =>
    get<SubscriptionRequestPage>('/v1/owner/subscription-requests', { status: params.status, search: params.search || undefined, page: params.page }),
  update: (id: number, data: { status?: SubscriptionRequestStatus; owner_notes?: string | null }) =>
    patch<{ data: SubscriptionRequest }>(`/v1/owner/subscription-requests/${id}`, data),
  remove: (id: number) => del<unknown>(`/v1/owner/subscription-requests/${id}`),
};

// ============================================
// Admin API
// ============================================

export const adminApi = {
  clearSessionsCache: () =>
    post<ApiResponse<{ message: string }>>('/v1/admin/clear-sessions-cache'),
};

// ============================================
// Issues API
// ============================================

export interface CreateIssueRequest {
  category: string;
  type: string;
  priority: string;
  description: string;
  steps_before_problem_appears: string;
  expected_result: string;
  actual_result: string;
  status: string;
}

export const issuesApi = {
  create: (data: CreateIssueRequest | FormData) => {
    if (data instanceof FormData) {
      return postMultipart<ApiResponse<any>>('/v1/issues', data);
    }

    return post<ApiResponse<any>>('/v1/issues', data);
  },

  list: () => get<ApiListResponse<any>>('/v1/issues'),

  update: (id: string | number, data: Partial<CreateIssueRequest>) =>
    put<ApiResponse<any>>(`/v1/issues/${id}`, data),

  delete: (id: string | number) => del<ApiResponse<any>>(`/v1/issues/${id}`),

  /** The conversation on a ticket (the sender and the support team). */
  replies: (id: string | number) => get<{ data: IssueReply[] }>(`/v1/issues/${id}/replies`),
  reply: (id: string | number, body: string) => post<{ data: IssueReply }>(`/v1/issues/${id}/replies`, { body }),
};

export interface IssueReply {
  id: number;
  from_staff: boolean;
  mine: boolean;
  name: string;
  body: string;
  created_at: string;
}

// ============================================
// OTA Key Helper
// ============================================

const OTA_KEY_BASE = 'base64:O1SYbrWf/E2F55hMwxyybGti4nt8tfO9LM56/7G3MDk=';

async function hashOTAKey(): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(OTA_KEY_BASE);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}

function createOTAHeaders(): Promise<HeadersInit> {
  return hashOTAKey().then(hashedKey => ({
    'Authorization': `Bearer ${getAuthToken() || ''}`,
    'Accept': 'application/json',
    'X-OTA-Key': hashedKey,
  }));
}

// ============================================
// App Versions API (OTA)
// ============================================

export const appVersionsApi = {
  list: async () => {
    const response = await fetch(buildUrl('/v1/ota'), {
      method: 'GET',
      headers: await createOTAHeaders(),
    });
    return handleResponse<ApiListResponse<AppVersion>>(response, true);
  },

  create: async (data: CreateAppVersionRequest, onProgress?: (progress: number) => void) => {
    const formData = buildFormData(data as unknown as Record<string, unknown>);
    // Use postMultipart for progress tracking, but need to use createOTAHeaders
    if (onProgress) {
      return new Promise<ApiResponse<AppVersion>>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        const url = buildUrl('/v1/ota/upload');

        xhr.open('POST', url, true);

        // Set OTA headers
        createOTAHeaders().then((headers) => {
          Object.entries(headers).forEach(([key, value]) => {
            if (value) xhr.setRequestHeader(key, value);
          });

          xhr.upload.addEventListener('progress', (event) => {
            if (event.lengthComputable) {
              const progress = Math.round((event.loaded / event.total) * 100);
              onProgress(progress);
            }
          });

          xhr.addEventListener('load', () => {
            if (xhr.status >= 200 && xhr.status < 300) {
              try {
                const response = JSON.parse(xhr.responseText);
                resolve(response as ApiResponse<AppVersion>);
              } catch (e) {
                reject(new Error('Invalid JSON response'));
              }
            } else {
              try {
                const error = JSON.parse(xhr.responseText);
                reject(error);
              } catch {
                reject(new Error(`HTTP ${xhr.status}: ${xhr.statusText}`));
              }
            }
          });

          xhr.addEventListener('error', () => reject(new Error('Network error')));
          xhr.addEventListener('abort', () => reject(new Error('Request aborted')));

          xhr.send(formData);
        });
      });
    }

    // Fallback to fetch if no progress callback
    const response = await fetch(buildUrl('/v1/ota/upload'), {
      method: 'POST',
      headers: await createOTAHeaders(),
      body: formData,
    });
    return handleResponse<ApiResponse<AppVersion>>(response, true);
  },

  update: async (id: number, data: Partial<CreateAppVersionRequest>) => {
    const formData = buildFormData(data as unknown as Record<string, unknown>);
    const response = await fetch(buildUrl(`/v1/ota/${id}`), {
      method: 'PUT',
      headers: await createOTAHeaders(),
      body: formData,
    });
    return handleResponse<ApiResponse<AppVersion>>(response, true);
  },

  delete: async (id: number) => {
    const response = await fetch(buildUrl(`/v1/ota/${id}`), {
      method: 'DELETE',
      headers: await createOTAHeaders(),
    });
    return handleResponse<ApiResponse<AppVersion>>(response, true);
  },
};

// ============================================
// Export all APIs
// ============================================

export interface PlatformNotification {
  id: string;
  data: { title: string; message: string; type?: string; action?: string; event?: string; actor_name?: string; url?: string; content_id?: string | number; course_id?: string | number; post_id?: string | number; chapter_id?: string | number; discussion_id?: string | number; student_id?: string };
  read_at: string | null;
  created_at: string;
}

export interface NotificationFilters {
  search?: string; type?: string; department_id?: string; course_id?: string; status?: string; from?: string; to?: string;
}

export interface NotificationOptions {
  departments: { id: number; name: string }[];
  courses: { id: number; title: string; department_ids: number[]; sendable: boolean }[];
}

export const notificationsApi = {
  list: (page = 1, filters: NotificationFilters = {}) => get<{ data: PlatformNotification[]; meta: { last_page: number; total: number; unread_count: number } }>('/v1/notifications', { page, ...filters }),
  options: () => get<NotificationOptions>('/v1/notifications/options'),
  /** `user_ids` sends to chosen students only (cannot be combined with courses). */
  send: (data: { title: string; message: string; course_id?: number; course_ids?: number[]; user_ids?: string[] }) => post<{ sent: number }>('/v1/notifications/send', data),
  /** Phone numbers (e.g. from an Excel sheet) to students: matching active students, inactive ones, and numbers with no student. */
  matchPhones: (phones: string[]) => post<{ students: { id: string; name: string; phone: string | null; code: string | null }[]; inactive: { id: string; name: string; phone: string | null; code: string | null }[]; not_found: string[]; checked: number }>('/v1/notifications/match-phones', { phones }),
  read: (id: string) => patch(`/v1/notifications/${id}/read`),
  readAll: () => patch('/v1/notifications/read-all'),
};

/** Google account linking ("forms" = import Google Forms quizzes, "backup" = owner's Drive backups). */
export type GooglePurpose = 'forms' | 'backup';
export interface GoogleStatus {
  configured: boolean;
  connected: boolean;
  needs_reconnect: boolean;
  email: string | null;
  connected_at: string | null;
  picker: { api_key: string | null; app_id: string | null } | null;
  /** False for connections made before the site listed forms itself (one reconnect fixes it). */
  can_list_forms?: boolean;
  /** Only the owner links / unlinks the platform's Google account. */
  can_manage?: boolean;
  last_backup: { ok: boolean; at: string; detail: string } | null;
}
export interface GoogleFormFile { id: string; name: string; modified_at: string | null; owned_by_me: boolean; owner: string | null }
/** Question bank: every question of the exams the user can see (instructors: their own). */
export interface BankAnswer { id: number; text: string; is_correct: boolean; reason: string | null; image: string | null; reason_image: string | null }
export interface BankQuestion {
  id: number;
  text: string;
  type: 'single_choice' | 'multiple_choice' | 'true_false' | 'short_answer';
  score: number;
  auto_correct: boolean;
  image: string | null;
  section: { title: string | null; image: string | null } | null;
  quiz: { id: number; title: string } | null;
  courses: { id: number; title: string }[];
  answers: BankAnswer[];
  created_at: string | null;
}
export interface BankFilters { courses: { id: number; title: string }[]; quizzes: { id: number; title: string; course_ids: number[] }[] }
export interface BankQuery { search?: string; course_id?: number | ''; quiz_id?: number | ''; type?: string; exclude_quiz_id?: number | string; page?: number; per_page?: number }
export const questionBankApi = {
  list: (query: BankQuery) => {
    const params = new URLSearchParams();
    Object.entries(query).forEach(([key, value]) => { if (value !== undefined && value !== null && value !== '') params.set(key, String(value)); });
    return get<{ data: BankQuestion[]; meta: { current_page: number; last_page: number; total: number; per_page: number } }>(`/v1/question-bank?${params.toString()}`);
  },
  filters: () => get<BankFilters>('/v1/question-bank/filters'),
};

export const googleApi = {
  status: (purpose: GooglePurpose) => get<GoogleStatus>(`/v1/google/status?purpose=${purpose}`),
  connect: (purpose: GooglePurpose) => post<{ url: string }>('/v1/google/connect', { purpose }),
  disconnect: (purpose: GooglePurpose) => del<{ connected: false }>(`/v1/google/connection?purpose=${purpose}`),
  pickerToken: () => post<{ access_token: string; expires_in: number }>('/v1/google/picker-token', {}),
  listForms: (search = '', pageToken = '') => {
    const params = new URLSearchParams();
    if (search) params.set('search', search);
    if (pageToken) params.set('page_token', pageToken);
    const query = params.toString();
    return get<{ forms: GoogleFormFile[]; next_page_token: string | null }>(`/v1/google-forms/forms${query ? `?${query}` : ''}`);
  },
  previewForm: (formId: string) => post<import('@/src/lib/google-forms-import').GoogleFormPreview>('/v1/google-forms/import/preview', { form_id: formId }),
};

export interface TimetableEntry { kind: 'course' | 'lecture' | 'exam' | 'live'; id: number; title: string; start: string | null; end: string | null; documents?: import('@/src/types').Attachment[] }
export interface DownloadRecord { id: number; file_name: string; first_name: string; last_name: string; created_at: string }
export const downloadsApi = {
  list: () => get<{ data: import('@/src/types').Attachment[] }>('/v1/downloads'),
  history: (page = 1) => get<{ data: DownloadRecord[]; last_page: number }>('/v1/downloads/history', { page }),
  download: async (id: string | number, name: string) => {
    const response = await fetch(buildUrl(`/v1/downloads/${id}`), { headers: createHeaders() });
    if (!response.ok) throw new ApiError(response.status, 'Download failed');
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement('a'); link.href = url; link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};
export const timetableApi = {
  list: () => get<{ entries: TimetableEntry[]; documents: import('@/src/types').Attachment[] }>('/v1/timetable'),
  upload: (id: string, form: FormData) => postMultipart(`/v1/timetable/${id}/documents`, form),
  /** Removes one schedule (image or file) from a subject. */
  remove: (courseId: string | number, attachmentId: string | number) => del<void>(`/v1/timetable/${courseId}/documents/${attachmentId}`),
};

export interface ContentAuditSnapshot { id: number; title: string; video: string | null; lecture_id: number | null; course_id: number | null; status: number; max_views: number | null; view_by_minute: number | null }
export interface StaffActivity {
  id: number; action: string; first_name: string; last_name: string; created_at: string;
  details?: {
    course?: { id: number; title: string | null; category_path: string[] };
    course_context_current?: boolean;
    chapter?: { id: number; title: string; type: 'chapter' | 'note' };
    lecture?: { id: number; title: string };
    import?: {
      item: { id: number; title: string; type: 'course' | 'chapter' | 'library' | 'category' | 'quiz' };
      total_phones: number; activated: number; pending: number; skipped: number;
    };
    pre_activation?: { phone: string; item: { id: number; title: string | null; type: 'course' | 'chapter' | 'library' | 'category' | 'quiz' } };
    /** The account the action was about (student, teacher, supervisor...), and what changed in it. */
    target_user?: { id: string; name: string; phone: string | null; email: string | null; student_code: string | null; role: number; status: number; university: string | null; faculty: string | null; centers: string | null };
    target_changes?: { field: string; from: string | number | null; to: string | number | null }[];
    views_adjust?: { delta: number; note: string | null };
    /** Any other item the action was about (social link, post, center...) and what changed in it. */
    subject?: { type: string; id: string | number; name: string | null };
    subject_changes?: { field: string; from: unknown; to: unknown }[];
    /** For something added: the fields that were entered (no secrets). */
    input?: Record<string, unknown>;
    created_id?: string | number;
    student_note?: string;
    notification?: NotificationActivity;
    exam?: EditedSnapshot<ExamActivitySnapshot>;
    exam_context_current?: boolean;
    live_session?: EditedSnapshot<LiveSessionActivitySnapshot>;
    before?: ContentAuditSnapshot; after?: ContentAuditSnapshot | null;
    view_history?: { student_id: string; name: string; count: number }[];
  } | null;
}
export interface ArchivedStudent { id: string; first_name: string; last_name: string; phone: string; deleted_at: string }
export const archivedStudentsApi = {
  list: (page: number, search: string) => get<{ data: ArchivedStudent[]; last_page?: number; next_page_url?: string | null }>('/v1/student-archives', { page, search }),
  recover: (id: string, mode: 'restore' | 'new') => post(`/v1/student-archives/${id}`, { mode }),
};
export interface DeviceDetails { device: string; browser: string; identifier: string; ip: string; at: string }
export type DeviceChangeReason = 'lost_or_broken' | 'new_device' | 'other';
export interface DeviceTransfer { reason?: DeviceChangeReason | null; receipt_url?: string | null; id: string; first_name: string; last_name: string; phone: string; email?: string | null; current_device: DeviceDetails | null; requested_device: DeviceDetails | null; device_transfer_count?: number; remaining_device_transfers?: number; device_request_count?: number }

// ---- Student profile tabs ----
export type DeviceRequestStatus = 'pending' | 'approved' | 'cancelled' | 'reset';
export interface StudentDevices {
  bound_device: DeviceDetails | null;
  pending_device: DeviceDetails | null;
  last_session: { device?: string | null; last_ip?: string | null; [key: string]: unknown } | null;
  /** How many device-change requests the student sent, ever. */
  requests_sent: number;
  changes_used: number;
  changes_limit: number;
  changes_remaining: number;
  requests: { id: number; status: DeviceRequestStatus; device: DeviceDetails | null; previous_device: DeviceDetails | null; decided_by: string | null; decided_at: string | null; created_at: string | null }[];
}
export interface StudentChapterViews {
  chapter_id: number; chapter: string; lecture: string | null; course_id: number | null; course: string | null;
  count: number; extra_views: number; base_limit: number; max_views: number; remaining_views: number | null; last_viewed_at: string | null;
  /** Watch time from the players' heartbeats (recorded from 23 Nov 2026 on). */
  watched_seconds?: number; last_position_seconds?: number | null; balance_seconds?: number; threshold_seconds?: number; duration?: string | null;
}
/** Reply to a watch-time heartbeat: whether this one counted a view, and the balance toward the next. */
export interface WatchState {
  tracked: boolean;
  percent: number;
  duration_seconds: number | null;
  threshold_seconds: number;
  views?: { count: number; limit: number; remaining: number | null };
  resume_seconds?: number;
  watch_access_state?: string;
  /** Reopened on the same device within 10 minutes: the last opening carries on (no new view). */
  carries_on?: boolean;
  /** A lesson is open on another device: this one may not play until it is closed there. */
  playing_elsewhere?: boolean;
}
export interface WatchHeartbeatResult {
  tracked: boolean;
  counted?: boolean;
  views?: { count: number; limit: number; remaining: number | null };
  balance_seconds?: number;
  threshold_seconds?: number;
  percent?: number;
  session_counted?: boolean;
  watched_seconds?: number;
}
export interface StudentViews {
  total_views: number;
  total_watched_seconds?: number;
  chapters: StudentChapterViews[];
  adjustments: { id: number; chapter_id: number; chapter: string | null; delta: number; note: string | null; actor: string; created_at: string }[];
  /** Every counted view (from 10 Dec 2026): pending until 5 more minutes are watched, else given back. */
  events?: StudentViewEvent[];
}
export interface StudentViewEvent {
  id: number; chapter_id: number; chapter: string | null;
  source: 'watch' | 'legacy'; status: 'pending' | 'confirmed' | 'refunded';
  device: string | null; ip: string | null; user_agent: string | null;
  position_seconds: number | null; threshold_seconds: number | null;
  required_seconds: number; watched_after_seconds: number;
  counted_at: string | null; confirmed_at: string | null; refunded_at: string | null;
}
export interface DailyViewReport {
  day: string; live: boolean; available_days: string[];
  totals: { counted: number; confirmed: number; given_back: number; pending: number; offline_or_old_app: number; students: number; device_switches: number };
  fast_views: { user_id: string; name: string | null; phone: string | null; chapter_id: number; chapter: string | null; views: number; devices: number; first_at: string; last_at: string }[];
  device_switches: { user_id: string; name: string | null; phone: string | null; switches: number; ips: number }[];
}
export const viewReportsApi = {
  daily: (day?: string) => get<{ data: DailyViewReport }>(`/v1/reports/views-daily${day ? `?day=${day}` : ''}`),
};
/** A student's support code: opens the account on staff's own phone for an hour, to look only. */
export interface StudentSupportCode {
  code: string;
  session_minutes: number;
  sessions: { id: number; staff: string | null; device: DeviceDetails | null; started_at: string; expires_at: string; ended_at: string | null; live: boolean }[];
}
export const studentInsightsApi = {
  supportCode: (studentId: string) => get<{ data: StudentSupportCode }>(`/v1/student/${studentId}/support-code`),
  rotateSupportCode: (studentId: string) => post<{ data: StudentSupportCode }>(`/v1/student/${studentId}/support-code/rotate`, {}),
  devices: (studentId: string) => get<{ data: StudentDevices }>(`/v1/student/${studentId}/devices`),
  views: (studentId: string) => get<{ data: StudentViews }>(`/v1/student/${studentId}/views`),
  /** The lessons the student keeps downloaded on the phone, as the app reported them. */
  offlineDownloads: (studentId: string) => get<{ data: OfflineDownloadRow[] }>(`/v1/student/${studentId}/offline-downloads`),
};

export interface OfflineDownloadRow { id: number; chapter_id: number; title: string | null; course_id: number | null; course_title: string | null; size: number; views: number; max_views: number; downloaded_at: string | null; removed_at: string | null; reported_at: string | null }
export interface OfflineDownloadStats {
  totals: { downloads: number; students: number; size: number; removed: number };
  top_courses: { course_id: number | null; course_title: string | null; downloads: number; students: number; size: number }[];
  top_lessons: { chapter_id: number; title: string | null; course_title: string | null; downloads: number }[];
  students: { id: string; name: string; phone: string; downloads: OfflineDownloadRow[] }[];
}

/** Notes on a student ("ملاحظات وتوجيهات"): staff and the student's teachers; newest first. */
export interface StudentNote {
  id: number;
  body: string;
  created_at: string | null;
  author: { id: string; name: string; role: 'owner' | 'admin' | 'supervisor' | 'instructor' } | null;
  can_delete: boolean;
}
export const studentNotesApi = {
  list: (studentId: string) => get<{ data: StudentNote[] }>(`/v1/student/${studentId}/notes`),
  add: (studentId: string, body: string) => post<{ data: StudentNote }>(`/v1/student/${studentId}/notes`, { body }),
  remove: (studentId: string, noteId: number) => del<unknown>(`/v1/student/${studentId}/notes/${noteId}`),
};

// ---- Supervisors (owner only) ----
export type LocalizedLabel = { ar: string; en: string };
export interface PermissionCatalog {
  groups: { key: string; label: LocalizedLabel }[];
  /** Dashboard sections; each permission is one action (view / add / edit / delete ...) of a section. */
  modules?: { key: string; group: string; label: LocalizedLabel; hint?: LocalizedLabel }[];
  permissions: { key: string; group: string; module?: string; action?: LocalizedLabel; label: LocalizedLabel; requires: string[] }[];
  presets: { key: string; label: LocalizedLabel; permissions: string[] }[];
  /** False for a supervisor managing supervisors: they can only give their own permissions. */
  can_grant_full_access?: boolean;
  profiles?: PermissionProfile[];
}
/** A named permission set ("ملف صلاحيات"): full access, or chosen permissions. */
export interface PermissionProfile { id: number; name: string; full_access: boolean; permissions: string[]; users_count: number; updated_at: string | null }
export interface PermissionProfileInput { name: string; full_access: boolean; permissions: string[] }
export const permissionProfilesApi = {
  list: () => get<{ data: PermissionProfile[] }>('/v1/owner/permission-profiles'),
  create: (data: PermissionProfileInput) => post<{ data: PermissionProfile }>('/v1/owner/permission-profiles', data),
  update: (id: number, data: PermissionProfileInput) => put<{ data: PermissionProfile }>(`/v1/owner/permission-profiles/${id}`, data),
  remove: (id: number) => del<unknown>(`/v1/owner/permission-profiles/${id}`),
};
export interface Supervisor {
  id: string; first_name: string; last_name: string; email: string; phone: string | null; active: boolean; permissions: string[]; created_at: string | null;
  /** True for a full admin (every permission). */
  full_access?: boolean;
  permission_profile?: { id: number; name: string } | null;
  actions_30_days?: number; last_action_at?: string | null; last_seen_at?: string | null;
  /** What the supervisor is assigned to; empty = everything their permissions allow. */
  scope_items?: StaffScope['items'];
}
export interface SupervisorInput { first_name?: string; last_name?: string; email?: string; phone?: string | null; password?: string; active?: boolean; permissions?: string[]; full_access?: boolean; permission_profile_id?: number | null }
export const supervisorsApi = {
  catalog: () => get<{ data: PermissionCatalog }>('/v1/owner/supervisor-permissions'),
  list: (search?: string) => get<{ data: Supervisor[] }>('/v1/owner/supervisors', { search: search || undefined }),
  create: (data: SupervisorInput) => post<{ data: Supervisor }>('/v1/owner/supervisors', data),
  update: (id: string, data: SupervisorInput) => put<{ data: Supervisor }>(`/v1/owner/supervisors/${id}`, data),
  remove: (id: string) => del<unknown>(`/v1/owner/supervisors/${id}`),
  activity: (id: string, page = 1) => get<{ data: StaffActivity[]; last_page: number }>(`/v1/owner/supervisors/${id}/activity`, { page }),
};
/** What a supervisor or teacher is assigned to (empty = no limit). */
export type StaffScopeType = 'category' | 'course' | 'lecture';
export interface StaffScope {
  category: number[]; course: number[]; lecture: number[]; limited: boolean;
  items: { type: StaffScopeType; id: number; kind: string; name: string; course?: string | null }[];
}
export interface StaffScopeTree {
  categories: { id: number; name: string; type: string; parent_id: number | null }[];
  courses: { id: number; title: string; category_id: number | null }[];
}
export const staffScopeApi = {
  tree: () => get<{ data: StaffScopeTree }>('/v1/owner/staff-scope-tree'),
  lectures: (courseId: number) => get<{ data: { id: number; title: string; course_id: number }[] }>('/v1/owner/staff-scope-tree/lectures', { course_id: courseId }),
  get: (userId: string) => get<{ data: StaffScope }>(`/v1/owner/staff-scope/${userId}`),
  save: (userId: string, data: Pick<StaffScope, 'category' | 'course' | 'lecture'>) => put<{ data: StaffScope }>(`/v1/owner/staff-scope/${userId}`, data),
  /** Yourself: the ids you may change; null = not limited. */
  mine: () => get<{ data: { categories: number[]; courses: number[]; lectures: number[] } | null }>('/v1/auth/staff-scope'),
};
export interface PendingActivationFilters { phone?: string; item_type?: string; course_id?: number }
export interface PendingActivationPage { data: { id: number; phone: string; item_type: string; title: string | null; category_path: string[]; created_at: string | null }[]; total: number; last_page: number }
/** Kinds of activity the owner's activity page filters by. */
export type ActivityType = 'device-requests' | 'device-decisions' | 'courses' | 'lessons' | 'accounts' | 'activations'
  | 'exams' | 'live' | 'notes-library' | 'community' | 'notifications' | 'structure' | 'staff' | 'settings' | 'logins';
/** Video settings any staff account can read (sleep timer, the automatic view percentage). */
export const videoSettingsApi = {
  get: () => get<{ sleep_per_minute?: number; view_percent?: number; accepts_video_uploads?: boolean; video_upload_blocked_message?: string | null }>('/v1/video-settings'),
};
/**
 * Before a lesson form sends a new video: when every video store on the servers reached its
 * limit, the platform takes no new videos. Say so right away, with the server's message,
 * instead of after the whole file was uploaded. (The server refuses it as well.)
 */
async function ensureVideoStorageHasRoom(data: unknown): Promise<void> {
  const video = (data as { video?: unknown } | null)?.video;
  if (typeof File === 'undefined' || !(video instanceof File)) return;
  const settings = await videoSettingsApi.get().catch(() => null);
  if (settings?.accepts_video_uploads !== false) return;
  const arabic = typeof document === 'undefined' || document.documentElement.lang !== 'en';
  const message = settings.video_upload_blocked_message
    || (arabic ? 'لا يمكن استقبال فيديوهات جديدة لأن مساحة التخزين ممتلئة. برجاء زيادة مساحة التخزين.' : 'New videos cannot be accepted because the storage is full. Please increase the storage space.');
  throw new ApiError(422, message, { video: [message] });
}
/** The owner's view rule: the share of a video a student must reach for a view to count. */
/** Owner: how many live sessions may run at the same time (default 3). */
export const liveSettingsApi = {
  get: () => get<{ live_limit: number; default: number }>('/v1/owner/live-settings'),
  update: (live_limit: number) => put<{ live_limit: number; default: number }>('/v1/owner/live-settings', { live_limit }),
};

/** A test account: a student number with everything open. */
export interface TestAccount { id: string; phone: string; name: string }
export const testAccountsApi = {
  list: () => get<{ data: TestAccount[] }>('/v1/owner/test-accounts'),
  save: (phones: string[]) => put<{ data: TestAccount[] }>('/v1/owner/test-accounts', { phones }),
};
export const viewSettingsApi = {
  get: () => get<{ view_percent: number }>('/v1/owner/view-settings'),
  update: (view_percent: number) => put<{ view_percent: number }>('/v1/owner/view-settings', { view_percent }),
};
export const ownerOperationsApi = {
  pendingActivations: (page = 1, filters: PendingActivationFilters = {}) => get<PendingActivationPage>('/v1/owner/pre-activations', { page, ...filters }),
  activity: (page = 1, filters?: { from?: string; to?: string; role?: 'Instructor' | 'Admin' | 'Supervisor'; user_id?: string; search?: string; type?: ActivityType }) => get<{ data: StaffActivity[]; last_page: number }>('/v1/owner/activity', { page, ...filters }),
  /** Everyone who did something in the last 90 days (for the "who" filter). */
  activityPeople: () => get<{ data: { id: string; name: string; group: 'Instructor' | 'Admin' | 'Supervisor' | 'Owner' | 'Other'; actions: number }[] }>('/v1/owner/activity/people'),
  devices: () => get<{ data: DeviceTransfer[] }>('/v1/owner/device-transfers'),
  approve: (id: string) => post(`/v1/owner/device-transfers/${id}/approve`),
  cancel: (id: string) => post(`/v1/owner/device-transfers/${id}/cancel`),
  resetDevice: (id: string) => post(`/v1/owner/device-transfers/${id}/reset`),
  /** Orders to delete offline downloads from students' phones (every download, or one subject's). */
  offlineDownloads: (phone?: string) => get<{ data: OfflineDownloadStats }>('/v1/owner/offline-downloads', phone ? { phone } : {}),
  downloadRevocations: () => get<{ data: DownloadRevocation[] }>('/v1/owner/download-revocations'),
  revokeDownloads: (scope: DownloadRevocation['scope'], targetId?: number) =>
    post<{ data: DownloadRevocation }>('/v1/owner/download-revocations', { scope, target_id: targetId ?? null }),
};

export interface DownloadRevocation { id: number; scope: 'all' | 'course' | 'chapter'; target_id: number | null; target_title: string | null; created_by?: string | null; created_at: string | null }

/** Money figures of one row of the financial reports. */
export interface FinanceFigures { activations: number; subject_activations: number; lesson_activations: number; paid_activations: number; students: number; revenue: number; teacher_share: number; platform_share: number }
export interface FinanceRow extends FinanceFigures { id: number | string; name: string; path?: string | null; price?: number | null; teacher?: string | null; share_percent?: number }
export type FinanceGroup = 'universities' | 'centers' | 'faculties' | 'departments' | 'courses' | 'instructors';
export interface FinanceTotals extends FinanceFigures { subject_revenue?: number; lesson_revenue?: number }
export interface FinanceMonth { month: string; revenue: number; teacher_share: number; platform_share: number; activations: number }
export interface FinanceDay { day: string; revenue: number; activations: number; paid_activations: number }
export interface FinanceReport {
  period: { from: string | null; to: string | null };
  currency: string;
  totals: FinanceTotals;
  monthly: FinanceMonth[];
  /** One row per day that had activations. */
  daily?: FinanceDay[];
  groups: Record<FinanceGroup, FinanceRow[]>;
  unpriced_courses: number;
  /** The same number of days right before the chosen period (only when a start date is chosen). */
  previous?: { period: { from: string | null; to: string | null }; totals: FinanceTotals; daily?: FinanceDay[]; monthly: FinanceMonth[] };
  /** 0 = Sunday ... 6 = Saturday. */
  weekdays?: { weekday: number; revenue: number; activations: number }[];
  /** Activations per hour of the day (0-23, Cairo time). */
  hours?: number[];
  /** How activations happened: a used code, a pre-activated phone number (sheet), or by hand. */
  sources?: { codes: number; sheet: number; other: number };
  /** Buyers whose first activation ever is in the period vs. earlier. */
  buyers?: { new: number; returning: number };
  /** Unpriced subjects students activated in the period (they count as 0). */
  unpriced_activity?: { id: number; name: string; path: string | null; activations: number; students: number }[];
}
export const financeApi = {
  report: (filters: { from?: string; to?: string } = {}) => get<FinanceReport>('/v1/reports/finance', filters),
};

/** GET /v1/dashboard/overview: a period next to the same-length period before it. */
export interface DashboardKpi { value: number; previous: number | null; change: number | null }
export type DashboardKpiKey =
  | 'activations' | 'subject_activations' | 'lesson_activations' | 'lessons_watched' | 'exam_attempts' | 'average_exam_score'
  | 'live_sessions' | 'community_posts' | 'community_replies' | 'support_issues' | 'device_requests'
  | 'new_students' | 'active_students' | 'buying_students' | 'revenue' | 'paid_activations';
export type DashboardSeriesKey = 'activations' | 'lessons_watched' | 'exam_attempts' | 'new_students' | 'revenue';
export type DashboardPoint = { bucket: string } & Partial<Record<DashboardSeriesKey, number>>;
export interface DashboardOverview {
  period: { from: string; to: string; days: number; unit: 'day' | 'month'; previous_from: string; previous_to: string };
  can: { students: boolean; money: boolean };
  currency: string;
  kpis: Partial<Record<DashboardKpiKey, DashboardKpi>>;
  series: { current: DashboardPoint[]; previous: DashboardPoint[] };
  totals: Partial<Record<'subjects_active' | 'subjects_draft' | 'lessons' | 'exams' | 'instructors' | 'library_items' | 'watch_hours' | 'students' | 'guardians' | 'students_with_device', number>>;
  pending: Partial<Record<'device_requests' | 'subscription_requests' | 'pre_activations' | 'support_issues' | 'subjects_draft', number>>;
  top: {
    subjects: { id: number; name: string; activations: number; revenue?: number }[];
    lessons: { id: number; name: string; viewers: number; watch_minutes: number }[];
    exams: { id: number; name: string; attempts: number; average: number }[];
    teachers: { id: string; name: string; activations: number; revenue?: number }[];
  };
  devices: { device: string; total: number }[];
  exam_scores: { band: string; total: number }[];
}
export const dashboardOverviewApi = {
  get: (filters: { from?: string; to?: string } = {}) => get<DashboardOverview>('/v1/dashboard/overview', filters),
};

export interface GuardianStudent { id: string; first_name: string; last_name: string; phone?: string; email?: string; student_code?: string; university?: { name: string } | null; faculty?: { name: string } | null; centers?: { name: string }[]; activated_courses?: { id: string; title: string }[]; parents: { id: string; first_name: string; last_name: string; email: string; phone: string }[] }
export const guardiansApi = {
  list: (page = 1) => get<{ data: GuardianStudent[]; last_page: number }>('/v1/guardians', { page }),
  send: (data: { to_user_id: string; student_id: string; content: string }) => post('/v1/feedback', { ...data, type: 'general', category: 'neutral' }),
};

export const api = {
  guardians: guardiansApi,
  ownerOperations: ownerOperationsApi,
  finance: financeApi,
  dashboardOverview: dashboardOverviewApi,
  studentInsights: studentInsightsApi,
  supervisors: supervisorsApi,
  staffScope: staffScopeApi,
  downloads: downloadsApi,
  timetable: timetableApi,
  notifications: notificationsApi,
  auth: authApi,
  centers: centersApi,
  chapters: chaptersApi,
  codes: codesApi,
  preActivation: preActivationApi,
  courses: coursesApi,
  departments: departmentsApi,
  discussions: discussionsApi,
  faculties: facultiesApi,
  languages: languagesApi,
  lectures: lecturesApi,
  levels: levelsApi,
  libraries: librariesApi,
  liveRooms: liveRoomsApi,
  notes: notesApi,
  studentNotifications: studentNotificationsApi,
  instructorDashboard: instructorDashboardApi,
  posts: postsApi,
  comments: commentsApi,
  quizzes: quizzesApi,
  quizQuestions: quizQuestionsApi,
  quizAttempts: quizAttemptsApi,
  quizUserAnswers: quizUserAnswerApi,
  quizAttemptResults: quizAttemptResultApi,
  universities: universitiesApi,
  userProgress: userProgressApi,
  students: studentsApi,
  instructors: instructorsApi,
  search: searchApi,
  dashboard: dashboardApi,
  platformFeature: platformFeatureApi,
  appUpdate: appUpdateApi,
  appConfig: appConfigApi,
  landingPlans: landingPlansApi,
  subscriptionRequests: subscriptionRequestsApi,
  socialLinks: socialLinksApi,
  appVersions: appVersionsApi,
  admin: adminApi,
  issues: issuesApi,
  lectureAnalytics: lectureAnalyticsApi,
  lectureQuestions: lectureQuestionsApi,
  parent: parentApi,
};

export default api;
