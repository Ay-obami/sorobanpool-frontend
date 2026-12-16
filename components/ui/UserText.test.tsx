import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { sanitizeUserText, UserText } from './UserText';

describe('sanitizeUserText', () => {
  it('removes bidi override and control characters', () => {
    expect(sanitizeUserText('pay‮evil‬\u0000now')).toBe('payevilnow');
  });
  it('treats null and undefined as empty', () => {
    expect(sanitizeUserText(null)).toBe('');
    expect(sanitizeUserText(undefined)).toBe('');
  });
});

describe('UserText', () => {
  it('shows markup as plain text and never creates elements from it', () => {
    const { container } = render(<UserText value={'<img src=x onerror=alert(1)><script>alert(2)</script>'} />);
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('script')).toBeNull();
    expect(screen.getByText(/<img src=x/)).toBeInTheDocument();
  });
  it('cuts very long text', () => {
    const { container } = render(<UserText value={'a'.repeat(600)} />);
    expect(container.textContent).toHaveLength(501);
    expect(container.textContent?.endsWith('…')).toBe(true);
  });
});
