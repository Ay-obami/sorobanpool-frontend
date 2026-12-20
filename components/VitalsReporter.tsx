'use client';
import { useEffect } from 'react';
import { useReportWebVitals } from 'next/web-vitals';
import { initVitals, onWebVitals } from '@/lib/vitals';
import { installGlobalErrorListeners } from '@/lib/client-error-reporter';

/**
 * Client component that reports Web Vitals and rate-limited, PII-scrubbed
 * client errors to the backend.
 */
export function VitalsReporter() {
  useEffect(() => {
    initVitals({ sampleRate: 1 }); // only mounted for sampled page views
    return installGlobalErrorListeners({ maxPerWindow: 10, windowMs: 60_000 });
  }, []);

  useReportWebVitals((metric) => {
    onWebVitals(metric);
  });

  return null;
}
