import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderIntl } from '@/tests/render';
import { ConfirmDialog, useConfirm } from './ConfirmDialog';

describe('ConfirmDialog (issues #254, #255)', () => {
  it('renders consequences and current pool details when provided', () => {
    const onAnswer = vi.fn();
    renderIntl(
      <ConfirmDialog
        onAnswer={onAnswer}
        title="Close this pool early?"
        body="Closing a pool early is irreversible."
        details={[
          { label: 'Current members', value: '6 members' },
          { label: 'Current tier', value: 'Tier 2 (₦1,350 / unit)' },
        ]}
        consequences={[
          'This action cannot be undone.',
          'No new members can join after closing.',
        ]}
        confirmLabel="Close pool now"
        cancelLabel="Cancel"
        variant="danger"
      />,
    );

    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveAccessibleName('Close this pool early?');
    expect(screen.getByText('Closing a pool early is irreversible.')).toBeInTheDocument();
    expect(screen.getByText('Current members')).toBeInTheDocument();
    expect(screen.getByText('6 members')).toBeInTheDocument();
    expect(screen.getByText('Current tier')).toBeInTheDocument();
    expect(screen.getByText('Tier 2 (₦1,350 / unit)')).toBeInTheDocument();
    expect(screen.getByText('This action cannot be undone.')).toBeInTheDocument();
    expect(screen.getByText('No new members can join after closing.')).toBeInTheDocument();

    // Danger variant focuses Cancel first to prevent accidental destructive confirmation
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
  });

  it('cycles focus on Tab and closes with false on Escape', () => {
    const onAnswer = vi.fn();
    renderIntl(
      <ConfirmDialog
        onAnswer={onAnswer}
        title="Cancel group buy?"
        confirmLabel="Yes, cancel"
        cancelLabel="Keep open"
        variant="danger"
      />,
    );

    const dialog = screen.getByRole('dialog');
    const keepOpen = screen.getByRole('button', { name: 'Keep open' });
    const confirm = screen.getByRole('button', { name: 'Yes, cancel' });

    expect(keepOpen).toHaveFocus();
    fireEvent.keyDown(dialog, { key: 'Tab' });
    expect(confirm).toHaveFocus();
    fireEvent.keyDown(dialog, { key: 'Tab' });
    expect(keepOpen).toHaveFocus();

    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onAnswer).toHaveBeenCalledWith(false);
  });

  it('does not render when open is false', () => {
    renderIntl(<ConfirmDialog open={false} onAnswer={vi.fn()} title="Hidden" />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('passes options through useConfirm().ask(options)', async () => {
    function Harness({ onDone }: { onDone: (v: boolean) => void }) {
      const { ask, dialog } = useConfirm();
      return (
        <>
          <button
            type="button"
            onClick={async () =>
              onDone(
                await ask({
                  title: 'Confirm close',
                  consequences: ['Irreversible action'],
                  confirmLabel: 'Proceed',
                }),
              )
            }
          >
            open
          </button>
          {dialog}
        </>
      );
    }

    const onDone = vi.fn();
    renderIntl(<Harness onDone={onDone} />);
    fireEvent.click(screen.getByRole('button', { name: 'open' }));
    expect(screen.getByRole('dialog')).toHaveAccessibleName('Confirm close');
    expect(screen.getByText('Irreversible action')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Proceed' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(true));
  });
});
