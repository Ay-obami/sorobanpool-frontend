'use client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import dynamic from 'next/dynamic';
import { useEffect, useState, type ReactNode } from 'react';
import { useCrossTabSignOut } from '@/lib/auth';
import { registerCacheClearer, useSession } from '@/lib/store';
import { VITALS_SAMPLE_RATE } from '@/lib/config';
import { ToastProvider } from '@/components/ui/Toast';

// Loaded after the page, and only for sampled page views, so most traders never download it.
const VitalsReporter = dynamic(() => import('@/components/VitalsReporter').then((m) => m.VitalsReporter), { ssr: false });

export function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(() => new QueryClient({ defaultOptions: { queries: { staleTime: 5_000, retry: 1, refetchOnWindowFocus: true } } }));
  const bootstrap = useSession((s) => s.bootstrap);
  const [sampled, setSampled] = useState(false);
  useCrossTabSignOut();
  useEffect(() => {
    const unregister = registerCacheClearer(() => client.clear());
    void bootstrap();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- decided in the browser only, so server and client render alike
    setSampled(Math.random() < VITALS_SAMPLE_RATE);
    return unregister;
  }, [bootstrap, client]);
  return (
    <QueryClientProvider client={client}>
      <ToastProvider>{children}</ToastProvider>
      {sampled && <VitalsReporter />}
    </QueryClientProvider>
  );
}
