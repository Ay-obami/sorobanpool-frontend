import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PoolTimeline } from './PoolTimeline';

// Labels come back as their keys, so assertions name the translation key.
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));

function currentStep(container: HTMLElement): string | null {
  return container.querySelector('[aria-current="step"]')?.textContent ?? null;
}

describe('PoolTimeline', () => {
  it('lists all seven steps in order', () => {
    const { container } = render(<PoolTimeline state="Open" iCollected={false} />);
    const items = container.querySelectorAll('li');
    expect(items).toHaveLength(7);
    expect(items[0]).toHaveTextContent('timeline.joining');
    expect(items[6]).toHaveTextContent('timeline.done');
  });

  it('marks the joining step as current for an open pool', () => {
    const { container } = render(<PoolTimeline state="Open" iCollected={false} />);
    expect(currentStep(container)).toContain('timeline.joining');
  });

  it('marks the supplier-accepted step as current once the pool is accepted', () => {
    const { container } = render(<PoolTimeline state="Accepted" iCollected={false} />);
    expect(currentStep(container)).toContain('timeline.accepted');
  });

  it('marks arrived as current on delivery, and collected once the member has collected', () => {
    const { container, unmount } = render(<PoolTimeline state="Delivered" iCollected={false} />);
    expect(currentStep(container)).toContain('timeline.arrived');
    unmount();

    const collected = render(<PoolTimeline state="Delivered" iCollected />);
    expect(currentStep(collected.container)).toContain('timeline.collected');
  });

  it('marks done as current when the pool is settled', () => {
    const { container } = render(<PoolTimeline state="Settled" iCollected />);
    expect(currentStep(container)).toContain('timeline.done');
  });

  it('shows a status message instead of the steps for a failed pool', () => {
    const { container } = render(<PoolTimeline state="Expired" iCollected={false} />);
    expect(screen.getByRole('status')).toHaveTextContent('timeline.failed');
    expect(container.querySelector('ol')).toBeNull();
  });
});
