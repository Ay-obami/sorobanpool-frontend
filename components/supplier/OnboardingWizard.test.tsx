import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderIntl } from '@/tests/render';

vi.mock('@/lib/api', () => ({ api: vi.fn().mockResolvedValue({}) }));
import { api } from '@/lib/api';
import { OnboardingWizard } from './OnboardingWizard';

const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

function fillBusiness() {
  type('Business name', 'Ade Foods');
  type('CAC registration number', 'RC123456');
  type('Business address', '12 Market Road');
  type('LGA', 'Garki');
  type(/What you sell/, 'rice, beans');
}

describe('OnboardingWizard', () => {
  beforeEach(() => vi.clearAllMocks());

  it('does not leave the business step until it is complete', () => {
    renderIntl(<OnboardingWizard onDone={vi.fn()} />);
    click('Next');
    expect(screen.getAllByRole('alert').length).toBeGreaterThan(0);
    expect(screen.getByText('Business details')).toBeInTheDocument();
    expect(api).not.toHaveBeenCalled();
  });

  it('goes through business, directors and review, then sends one application', async () => {
    const onDone = vi.fn();
    renderIntl(<OnboardingWizard onDone={onDone} />);
    fillBusiness();
    click('Next');
    expect(screen.getByText('Director details')).toBeInTheDocument();

    click('Next'); // an empty director blocks the step
    expect(screen.getAllByRole('alert').length).toBeGreaterThan(0);
    type('Full name', 'Ade Bello');
    type('Email', 'ade@example.com');
    type(/Phone number/, '08012345678');
    click('Next');

    expect(screen.getByTestId('review')).toHaveTextContent('Ade Foods');
    expect(screen.getByTestId('review')).toHaveTextContent('Ade Bello');
    expect(api).not.toHaveBeenCalled(); // nothing is sent before the last step
    click('Submit for review');
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(api).toHaveBeenCalledWith('/suppliers/apply', { body: expect.objectContaining({ businessName: 'Ade Foods', categories: ['rice', 'beans'], directors: [expect.objectContaining({ fullName: 'Ade Bello', phone: '08012345678' })] }) });
  });

  it('lets the applicant go back and add or remove directors', () => {
    renderIntl(<OnboardingWizard onDone={vi.fn()} />);
    fillBusiness();
    click('Next');
    click('Add another director');
    expect(screen.getAllByTestId('director')).toHaveLength(2);
    click('Remove director 2');
    expect(screen.getAllByTestId('director')).toHaveLength(1);
    click('Back');
    expect(screen.getByText('Business details')).toBeInTheDocument();
  });
});
