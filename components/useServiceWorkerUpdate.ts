'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { requestLeaveConfirmation } from '@/lib/usePaymentLeaveGuard';

export interface ServiceWorkerUpdateState {
  updateReady: boolean;
  formBlocked: boolean;
  applyUpdate: () => void;
  confirmUpdateDuringForm: () => void;
  cancelFormPrompt: () => void;
  dismissUpdate: () => void;
}

/**
 * Returns true if the user is actively typing in an input/form or has unsaved edits in any form.
 * Used to avoid interrupting form entry with an automatic reload.
 */
export function hasActiveOrDirtyForm(): boolean {
  if (typeof document === 'undefined') return false;

  const active = document.activeElement;
  if (active instanceof HTMLElement) {
    const tag = active.tagName;
    if (active.isContentEditable) return true;
    if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (tag === 'INPUT') {
      const type = (active as HTMLInputElement).type?.toLowerCase();
      if (type !== 'button' && type !== 'submit' && type !== 'reset') return true;
    }
  }

  for (const form of Array.from(document.querySelectorAll('form'))) {
    if (form.dataset.dirty === 'true') return true;
    for (const el of Array.from(form.elements)) {
      if (el instanceof HTMLInputElement) {
        if (el.type === 'checkbox' || el.type === 'radio') {
          if (el.checked !== el.defaultChecked) return true;
        } else if (el.value !== el.defaultValue) {
          return true;
        }
      } else if (el instanceof HTMLTextAreaElement) {
        if (el.value !== el.defaultValue) return true;
      } else if (el instanceof HTMLSelectElement) {
        if (Array.from(el.options).some((opt) => opt.selected !== opt.defaultSelected)) return true;
      }
    }
  }

  for (const el of Array.from(document.querySelectorAll('input, textarea'))) {
    if (el instanceof HTMLInputElement && el.type !== 'checkbox' && el.type !== 'radio' && el.value !== el.defaultValue) {
      return true;
    }
    if (el instanceof HTMLTextAreaElement && el.value !== el.defaultValue) {
      return true;
    }
  }

  return false;
}

export function useServiceWorkerUpdate(
  registration: ServiceWorkerRegistration | null,
): ServiceWorkerUpdateState {
  const [updateReady, setUpdateReady] = useState(false);
  const [formBlocked, setFormBlocked] = useState(false);
  const userAccepted = useRef(false);
  const forceReload = useRef(false);
  const isReloading = useRef(false);

  // Detect waiting worker
  useEffect(() => {
    if (!registration) return;

    // If an active controller exists and a worker is waiting, an update is already downloaded
    if (registration.waiting && navigator.serviceWorker?.controller) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the registration once it exists; the browser fires no event for a worker already waiting
      setUpdateReady(true);
    }

    const onUpdateFound = () => {
      const installing = registration.installing;
      if (!installing) return;

      const onStateChange = () => {
        // If state moved to 'installed' and we have an existing controller, this is an update ready
        if (installing.state === 'installed' && navigator.serviceWorker?.controller) {
          setUpdateReady(true);
        }
      };

      installing.addEventListener('statechange', onStateChange);
    };

    registration.addEventListener('updatefound', onUpdateFound);

    return () => {
      registration.removeEventListener('updatefound', onUpdateFound);
    };
  }, [registration]);

  // Handle controllerchange and reload exactly once (never auto-reload during an active/dirty form)
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;

    const onControllerChange = () => {
      if (!userAccepted.current || isReloading.current) return;
      if (!forceReload.current && hasActiveOrDirtyForm()) {
        setFormBlocked(true);
        return;
      }
      isReloading.current = true;
      window.location.reload();
    };

    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
    return () => {
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
    };
  }, []);

  // Check for updates on visibility regain and on an interval
  useEffect(() => {
    if (!registration) return;

    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void registration.update().catch(() => undefined);
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    const interval = setInterval(() => {
      void registration.update().catch(() => undefined);
    }, 60 * 60 * 1000);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      clearInterval(interval);
    };
  }, [registration]);

  const triggerUpdate = useCallback(() => {
    if (!registration?.waiting) {
      if (userAccepted.current && !isReloading.current) {
        isReloading.current = true;
        window.location.reload();
      }
      return;
    }
    const waiting = registration.waiting;
    const proceed = () => {
      userAccepted.current = true;
      waiting.postMessage('SKIP_WAITING');
    };
    if (requestLeaveConfirmation(proceed)) return;
    proceed();
  }, [registration]);

  const applyUpdate = useCallback(() => {
    if (!registration?.waiting) return;
    if (hasActiveOrDirtyForm()) {
      setFormBlocked(true);
      return;
    }
    triggerUpdate();
  }, [registration, triggerUpdate]);

  const confirmUpdateDuringForm = useCallback(() => {
    setFormBlocked(false);
    forceReload.current = true;
    triggerUpdate();
  }, [triggerUpdate]);

  const cancelFormPrompt = useCallback(() => {
    setFormBlocked(false);
  }, []);

  const dismissUpdate = useCallback(() => {
    setFormBlocked(false);
    setUpdateReady(false);
  }, []);

  return { updateReady, formBlocked, applyUpdate, confirmUpdateDuringForm, cancelFormPrompt, dismissUpdate };
}
