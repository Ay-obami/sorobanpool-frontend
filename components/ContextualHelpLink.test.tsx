import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderIntl } from '@/tests/render';
import { ContextualHelpLink, type HelpSection } from './ContextualHelpLink';

describe('ContextualHelpLink', () => {
  const sections: HelpSection[] = [
    'how-it-works',
    'payment',
    'refund',
    'disputes',
    'pickup',
    'passkey',
  ];

  describe('link target — href points to /help#<section>', () => {
    for (const section of sections) {
      it(`section="${section}" → href="/help#${section}"`, () => {
        renderIntl(<ContextualHelpLink section={section} />);
        const link = screen.getByRole('link');
        expect(link).toHaveAttribute('href', `/help#${section}`);
      });
    }
  });

  describe('data-help-section attribute for test selectors', () => {
    for (const section of sections) {
      it(`sets data-help-section="${section}"`, () => {
        renderIntl(<ContextualHelpLink section={section} />);
        const link = screen.getByRole('link');
        expect(link).toHaveAttribute('data-help-section', section);
      });
    }
  });

  describe('localised label', () => {
    it('renders the en label "Help"', () => {
      renderIntl(<ContextualHelpLink section="how-it-works" />, 'en');
      expect(screen.getByRole('link', { name: 'Help' })).toBeInTheDocument();
    });

    it('renders the pcm label (falls back gracefully — still visible text)', () => {
      renderIntl(<ContextualHelpLink section="payment" />, 'pcm');
      const link = screen.getByRole('link');
      expect(link.textContent?.trim().length).toBeGreaterThan(0);
    });
  });

  describe('custom className override', () => {
    it('applies a custom className instead of the default', () => {
      renderIntl(<ContextualHelpLink section="refund" className="my-custom-class" />);
      expect(screen.getByRole('link')).toHaveClass('my-custom-class');
    });

    it('applies the default className when none is provided', () => {
      renderIntl(<ContextualHelpLink section="disputes" />);
      expect(screen.getByRole('link')).toHaveClass('text-emerald-700');
    });
  });
});
