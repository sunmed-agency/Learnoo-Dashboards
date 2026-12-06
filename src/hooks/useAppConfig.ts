import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import api from '@/src/lib/api';
import type { AppConfig, AppConfigPayload } from '@/src/lib/app-config';

const QUERY_KEY = 'appConfig';

export function useAppConfig() {
  return useQuery<AppConfig>({
    queryKey: [QUERY_KEY],
    queryFn: async () => (await api.appConfig.get()).data,
  });
}

/** An empty body puts every value back to the default the app ships with. */
export function useSaveAppConfig() {
  const queryClient = useQueryClient();

  return useMutation<AppConfig, Error, AppConfigPayload | Record<string, never>>({
    mutationFn: async (config) => (await api.appConfig.update(config)).data,
    onSuccess: (saved) => queryClient.setQueryData([QUERY_KEY], saved),
  });
}
