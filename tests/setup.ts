import '@testing-library/jest-dom/vitest';
import { vi } from 'vitest';

// Components that call `useRouter` render outside the app router in tests. A test can mock this again to assert on it.
vi.mock('next/navigation', async (orig) => ({
  ...(await orig<typeof import('next/navigation')>()),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn(), back: vi.fn(), forward: vi.fn(), refresh: vi.fn() }),
  usePathname: () => '/',
}));
