import { render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { describe, expect, it } from 'vitest';
import { CaseContext } from '@/components/dispute/CaseContext';
import en from '@/messages/en.json';

const wrap = (ui: React.ReactNode) => render(<NextIntlClientProvider locale="en" messages={en}>{ui}</NextIntlClientProvider>);

describe('CaseContext', () => {
  it('shows terms, the case timeline oldest first, and each side’s statement', () => {
    wrap(
      <CaseContext
        reasonCode="Short"
        terms={{ title: 'Rice 50kg', supplier: 'Ade Foods', totalUnits: 40, finalUnitPrice: '0.8' }}
        events={[
          { id: '2', at: '2026-11-10T10:00:00Z', label: 'Dispute opened' },
          { id: '1', at: '2026-11-09T10:00:00Z', label: 'Delivered' },
        ]}
        statements={[{ id: 's1', party: 'opener', at: '2026-11-10T10:05:00Z', text: 'Only 30 bags arrived.' }]}
      />,
    );
    expect(screen.getByText('Rice 50kg')).toBeInTheDocument();
    expect(screen.getByText('Short delivery')).toBeInTheDocument();
    const items = screen.getAllByRole('listitem');
    expect(items[0]).toHaveTextContent('Delivered');
    expect(items[1]).toHaveTextContent('Dispute opened');
    expect(screen.getByText('Only 30 bags arrived.')).toBeInTheDocument();
    expect(screen.getByText(/Buyer/)).toBeInTheDocument();
  });

  it('renders statement markup as text', () => {
    const { container } = wrap(<CaseContext statements={[{ id: 's', party: 'supplier', at: '2026-11-10T10:05:00Z', text: '<img src=x onerror=alert(1)>' }]} />);
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText(/<img src=x/)).toBeInTheDocument();
  });

  it('says so when there is nothing to show', () => {
    wrap(<CaseContext />);
    expect(screen.getByText('No terms on record.')).toBeInTheDocument();
    expect(screen.getByText('No events yet.')).toBeInTheDocument();
    expect(screen.getByText('No statements yet.')).toBeInTheDocument();
  });
});
