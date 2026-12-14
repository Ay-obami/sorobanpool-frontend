'use client';
import { useEffect } from 'react';
import { useReportWebVitals } from 'next/web-vitals';
import { initVitals, onWebVitals } from '@/lib/vitals';

/**
 * Client component that reports Web Vitals to the backend.
 * Uses Next.js's built-in web vitals hook.
 */
export function VitalsReporter() {
  useEffect(() => {
    initVitals({ sampleRate: 1 }); // only mounted for sampled page views
  }, []);

  useReportWebVitals((metric) => {
    onWebVitals(metric);
  });

  return null;
}
