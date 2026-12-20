import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderIntl } from '@/tests/render';
import type { SupplierNotification } from '@/lib/types';

vi.mock('@/lib/api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api')>()),
  getSupplierNotifications: vi.fn(),
  markSupplierNotificationRead: vi.fn(),
  markAllSupplierNotificationsRead: vi.fn(),
}));
vi.mock('next/link', () => ({
  default: ({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

import {
  getSupplierNotifications,
  markAllSupplierNotificationsRead,
  markSupplierNotificationRead,
} from '@/lib/api';
import { NotificationsInbox } from './NotificationsInbox';

function wrap(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderIntl(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

const sampleNotifications: SupplierNotification[] = [
  {
    id: 'n-1',
    kind: 'POOL_FILLED',
    title: 'Pool filled: Rice 50kg',
    body: 'Accept within 24 hours to lock in the order.',
    createdAt: '2026-12-20T10:00:00.000Z',
    read: false,
    href: '/supplier',
  },
  {
    id: 'n-2',
    kind: 'DISPUTE_OPENED',
    title: 'New dispute opened',
    body: 'A buyer reported damaged packaging on Beans 50kg.',
    createdAt: '2026-12-20T12:00:00.000Z',
    read: false,
    href: '/supplier/disputes',
  },
  {
    id: 'n-3',
    kind: 'PAYOUT_SETTLED',
    title: 'Payout settled',
    body: 'Your settlement for Palm Oil 25L is ready.',
    createdAt: '2026-12-19T09:00:00.000Z',
    read: true,
    href: 'https://evil.example/phish',
  },
];

describe('NotificationsInbox', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSupplierNotifications).mockResolvedValue(sampleNotifications.map((n) => ({ ...n })));
    vi.mocked(markSupplierNotificationRead).mockResolvedValue(undefined);
    vi.mocked(markAllSupplierNotificationsRead).mockResolvedValue(undefined);
  });

  it('renders notifications list and accurate unread count', async () => {
    wrap(<NotificationsInbox />);

    expect(await screen.findByTestId('notifications-list')).toBeInTheDocument();
    expect(screen.getByTestId('notifications-unread-count')).toHaveTextContent('2 unread');
    expect(screen.getByText('Pool filled: Rice 50kg')).toBeInTheDocument();
    expect(screen.getByText('New dispute opened')).toBeInTheDocument();
    expect(screen.getByText('Payout settled')).toBeInTheDocument();

    // Safe internal links render, external URLs are not rendered as links
    const links = screen.getAllByRole('link', { name: 'View' });
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['/supplier/disputes', '/supplier']);
  });

  it('marks a single notification as read and decrements unread count', async () => {
    wrap(<NotificationsInbox />);
    await screen.findByTestId('mark-read-n-1');

    fireEvent.click(screen.getByTestId('mark-read-n-1'));

    await waitFor(() => {
      expect(markSupplierNotificationRead).toHaveBeenCalledWith('n-1');
    });
    await waitFor(() => {
      expect(screen.getByTestId('notifications-unread-count')).toHaveTextContent('1 unread');
    });
    expect(screen.getByTestId('read-badge-n-1')).toHaveTextContent('Read');
    expect(screen.queryByTestId('mark-read-n-1')).toBeNull();
  });

  it('marks all notifications as read', async () => {
    wrap(<NotificationsInbox />);
    await screen.findByTestId('mark-all-read');

    fireEvent.click(screen.getByTestId('mark-all-read'));

    await waitFor(() => {
      expect(markAllSupplierNotificationsRead).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(screen.getByTestId('notifications-unread-count')).toHaveTextContent('0 unread');
    });
    expect(screen.getByTestId('notifications-all-read')).toBeInTheDocument();
  });

  it('shows empty state when there are no notifications', async () => {
    vi.mocked(getSupplierNotifications).mockResolvedValue([]);
    wrap(<NotificationsInbox />);

    expect(await screen.findByTestId('notifications-empty')).toBeInTheDocument();
    expect(screen.getByTestId('notifications-unread-count')).toHaveTextContent('0 unread');
  });

  it('shows an error explainer when notifications fail to load', async () => {
    vi.mocked(getSupplierNotifications).mockRejectedValue(new Error('network down'));
    wrap(<NotificationsInbox />);

    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
