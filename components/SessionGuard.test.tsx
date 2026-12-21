import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderIntl } from '@/tests/render';
import { STAFF_IDLE_MINUTES } from '@/lib/config';
import { WARNING_SECONDS } from '@/lib/idle';
import { useSession } from '@/lib/store';

const replaceMock = vi.fn();

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: replaceMock, push: vi.fn(), prefetch: vi.fn(), back: vi.fn(), forward: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/admin/risk',
}));

const { SessionGuard } = await import('./SessionGuard');

describe('SessionGuard idle timeout warning (#280)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-20T12:00:00.000Z'));
    replaceMock.mockReset();
    useSession.setState({
      status: 'authed',
      me: { id: '1', phone: '+234', displayName: 'Admin', language: 'EN', walletAddress: null, roles: ['ADMIN'] },
      devicePublicKey: null,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('warns one minute before timeout with an accessible alertdialog and live announcement', () => {
    const signOutSpy = vi.spyOn(useSession.getState(), 'signOut').mockImplementation(() => undefined);
    renderIntl(<SessionGuard />);

    expect(screen.queryByRole('alertdialog')).toBeNull();

    // Advance up to 61 seconds remaining -> still hidden
    act(() => {
      vi.advanceTimersByTime(STAFF_IDLE_MINUTES * 60_000 - (WARNING_SECONDS + 1) * 1000);
    });
    expect(screen.queryByRole('alertdialog')).toBeNull();

    // Advance 2 seconds -> inside the 1-minute warning window
    act(() => {
      vi.advanceTimersByTime(2_000);
    });

    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(dialog).toHaveAttribute('aria-labelledby', 'idle-h');
    expect(dialog).toHaveAttribute('aria-describedby', 'idle-desc');

    const liveStatus = screen.getByRole('status');
    expect(liveStatus).toHaveAttribute('aria-live', 'assertive');
    expect(liveStatus).toHaveAttribute('aria-atomic', 'true');
    expect(liveStatus).toHaveTextContent(/60 seconds/i);
    expect(screen.getByRole('button', { name: /Stay signed in/i })).toHaveFocus();
    expect(signOutSpy).not.toHaveBeenCalled();
  });

  it('extends the session when clicking Stay signed in or pressing Escape', () => {
    const signOutSpy = vi.spyOn(useSession.getState(), 'signOut').mockImplementation(() => undefined);
    renderIntl(<SessionGuard />);

    act(() => {
      vi.advanceTimersByTime((STAFF_IDLE_MINUTES - 1) * 60_000 + 2_000);
    });
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Stay signed in/i }));
    expect(screen.queryByRole('alertdialog')).toBeNull();

    // Advance past the original expiry -> must not sign out
    act(() => {
      vi.advanceTimersByTime(65_000);
    });
    expect(signOutSpy).not.toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();

    // Trigger warning again (total elapsed since extend: 65s + (STAFF_IDLE_MINUTES - 2)m + 10s = 14m15s -> 45s left)
    act(() => {
      vi.advanceTimersByTime((STAFF_IDLE_MINUTES - 2) * 60_000 + 10_000);
    });
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('signs out and redirects to onboarding when countdown expires or user clicks Sign out now', () => {
    const signOutSpy = vi.spyOn(useSession.getState(), 'signOut').mockImplementation(() => undefined);
    const { unmount } = renderIntl(<SessionGuard />);

    act(() => {
      vi.advanceTimersByTime(STAFF_IDLE_MINUTES * 60_000 + 1_000);
    });

    expect(signOutSpy).toHaveBeenCalledTimes(1);
    expect(replaceMock).toHaveBeenCalledWith('/onboarding?next=%2Fadmin%2Frisk');
    unmount();

    // Explicit sign-out button inside warning dialog
    signOutSpy.mockClear();
    replaceMock.mockClear();
    renderIntl(<SessionGuard />);
    act(() => {
      vi.advanceTimersByTime((STAFF_IDLE_MINUTES - 1) * 60_000 + 2_000);
    });
    fireEvent.click(screen.getByRole('button', { name: /Sign out now/i }));
    expect(signOutSpy).toHaveBeenCalledTimes(1);
    expect(replaceMock).toHaveBeenCalledWith('/onboarding?next=%2Fadmin%2Frisk');
  });
});
