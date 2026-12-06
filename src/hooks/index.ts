// ============================================
// Shared Hook Types & Utilities
// ============================================

import { useState, useCallback, useEffect, useRef } from 'react';
import { ApiError, clearApiListCache, getApiErrorMessage } from '@/src/lib/api';

export interface QueryState<T> {
  data: T | null;
  isLoading: boolean;
  error: string | null;
  isError: boolean;
}

export interface MutationState<T> {
  data: T | null;
  isLoading: boolean;
  error: string | null;
  isError: boolean;
  isSuccess: boolean;
}

export type QueryOptions = {
  enabled?: boolean;
  refetchOnWindowFocus?: boolean;
  refetchInterval?: number;
  initialData?: unknown;
};

/** Keys allowed on the optional trailing `QueryOptions` argument to hooks from `createQueryHook`. */
const QUERY_OPTION_KEYS = new Set<string>([
  'enabled',
  'refetchOnWindowFocus',
  'refetchInterval',
  'initialData',
]);

function isTrailingQueryOptions(value: unknown): value is QueryOptions {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const keys = Object.keys(value as Record<string, unknown>);
  if (keys.length === 0) {
    return false;
  }
  return keys.every((k) => QUERY_OPTION_KEYS.has(k));
}

// ============================================
// Base Query Hook Factory
// ============================================

export function createQueryHook<T, P extends unknown[] = []>(
  fetcher: (...params: P) => Promise<T>,
  defaultOptions: QueryOptions = {}
) {
  return function useQuery(...paramsAndOptions: [...P, QueryOptions?]) {
    const maybeOptions =
      paramsAndOptions.length > 0 &&
        isTrailingQueryOptions(paramsAndOptions[paramsAndOptions.length - 1])
        ? (paramsAndOptions.pop() as QueryOptions)
        : {};
    const params = paramsAndOptions as unknown as P;
    const options = maybeOptions;

    const mergedOptions = { ...defaultOptions, ...options };
    const [state, setState] = useState<QueryState<T>>({
      data: mergedOptions.initialData as T | null,
      isLoading: mergedOptions.enabled !== false,
      error: null,
      isError: false,
    });

    const paramsRef = useRef(params);
    const isMountedRef = useRef(true);

    const execute = useCallback(async () => {
      // if (mergedOptions.enabled === false) return;

      setState((prev) => ({ ...prev, isLoading: true, error: null, isError: false }));

      try {
        const data = await fetcher(...paramsRef.current);
        if (isMountedRef.current) {
          setState({ data, isLoading: false, error: null, isError: false });
        }
        return data;
      } catch (error) {
        if (isMountedRef.current) {
          const message = error instanceof ApiError
            ? error.message
            : 'An error occurred while fetching data';
          setState({ data: null, isLoading: false, error: message, isError: true });
        }
        throw error;
      }
    }, []);

    // Background refreshes (focus, interval) may use the short list cache.
    const refresh = useCallback(() => {
      paramsRef.current = params;
      return execute();
    }, [params]);

    // A page asks again (usually after a change): always fresh from the server.
    const refetch = useCallback(() => {
      clearApiListCache();
      return refresh();
    }, [refresh]);

    const serializedParams = JSON.stringify(params);

    useEffect(() => {
      isMountedRef.current = true;
      paramsRef.current = params;
      if (mergedOptions.enabled === false) return;
      execute().catch((error) => {
        // Error is already handled inside execute (setState), 
        // we just need to prevent an unhandled promise rejection.
        console.error('Query execution failed:', error);
      });

      return () => {
        isMountedRef.current = false;
      };
    }, [serializedParams, mergedOptions.enabled]);

    // Refetch on window focus
    useEffect(() => {
      if (!mergedOptions.refetchOnWindowFocus) return;

      const handleFocus = () => {
        if (document.visibilityState === 'visible') {
          refresh().catch(() => { });
        }
      };

      document.addEventListener('visibilitychange', handleFocus);
      return () => document.removeEventListener('visibilitychange', handleFocus);
    }, [refresh, mergedOptions.refetchOnWindowFocus]);

    // Refetch interval
    useEffect(() => {
      if (!mergedOptions.refetchInterval) return;

      const interval = setInterval(() => refresh().catch(() => { }), mergedOptions.refetchInterval);
      return () => clearInterval(interval);
    }, [refresh, mergedOptions.refetchInterval]);

    return { ...state, refetch };
  };
}

// ============================================
// Base Mutation Hook Factory
// ============================================

export function createMutationHook<T, P extends unknown[] = []>(
  mutator: (...params: P) => Promise<T>
) {
  return function useMutation() {
    const [state, setState] = useState<MutationState<T>>({
      data: null,
      isLoading: false,
      error: null,
      isError: false,
      isSuccess: false,
    });

    const mutate = useCallback(async (...params: P) => {
      setState({ data: null, isLoading: true, error: null, isError: false, isSuccess: false });

      try {
        const data = await mutator(...params);
        setState({ data, isLoading: false, error: null, isError: false, isSuccess: true });
        return data;
      } catch (error) {
        const message = error instanceof ApiError
          ? error.message
          : 'An error occurred while processing the request';
        setState({ data: null, isLoading: false, error: message, isError: true, isSuccess: false });
        throw error;
      }
    }, []);

    const reset = useCallback(() => {
      setState({ data: null, isLoading: false, error: null, isError: false, isSuccess: false });
    }, []);

    return { ...state, mutate, mutateAsync: mutate, reset };
  };
}

// ============================================
// Re-export all API-specific hooks
// ============================================

export * from './useAuth';
export * from './useCenters';
export { useCodes, useActivateCode } from './useCodes';
export { usePreActivations, useUploadPreActivation, useDeletePreActivation } from './usePreActivation';
export { useDashboardStats, useActivityData, useEngagementData, useRecentActivity } from './useDashboard';
export { usePlatformFeature, useUpdatePlatformFeature } from './usePlatformFeature';
export { useAppUpdateSettings, useSaveAppUpdateSettings } from './useAppUpdateSettings';
export { useAppConfig, useSaveAppConfig } from './useAppConfig';
export { useLandingPlans, useSaveLandingPlans } from './useLandingPlans';
export { useSubscriptionRequests, useUpdateSubscriptionRequest, useDeleteSubscriptionRequest } from './useSubscriptionRequests';
export * from './useDepartments';
export * from './useFaculties';
export * from './useUniversities';
export * from './useLevels';
export * from './useLibraries';
export * from './useLectures';
export * from './useChapters';
export * from './useQuizzes';
export * from './usePosts';
export * from './useCodes';
export * from './useLiveRooms';
export * from './useNotes';
export * from './useStudents';
export * from './useInstructors';
export * from './useCourses';
export * from './useAppVersions';
export * from './useExamCheatingGuard';
export * from './useEchoOTP';
export * from './useStudentNotifications';
export * from './useParent';

