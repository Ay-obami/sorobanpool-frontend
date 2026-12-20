import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SharePreview } from './SharePreview';

vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => ({ sharePreview: 'Share card preview', sharePreviewHelp: 'Members will see the selected offer title and image.' })[key],
}));

describe('SharePreview', () => {
  it('shows the selected title and image and updates when they change', () => {
    const { rerender } = render(<SharePreview title="Rice" image="http://localhost:3000/v1/images/rice.jpg" />);
    expect(screen.getByText('Rice')).toBeInTheDocument();
    expect(screen.getByRole('img').getAttribute('src')).toContain('rice.jpg');
    rerender(<SharePreview title="Beans" image="http://localhost:3000/v1/images/beans.jpg" />);
    expect(screen.getByText('Beans')).toBeInTheDocument();
    expect(screen.getByRole('img').getAttribute('src')).toContain('beans.jpg');
  });

  it('shows a placeholder when the image is missing', () => {
    render(<SharePreview title="Rice" />);
    expect(screen.getByRole('img').getAttribute('src')).toContain('product-placeholder.svg');
  });
});
