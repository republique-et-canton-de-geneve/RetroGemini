import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ConsoleConfirmDialog from '../components/admin/ConsoleConfirmDialog';
import LanguageProvider from '../i18n/LanguageProvider';

/**
 * The console's confirmation of an action it cannot undo, which replaced the
 * browser's `confirm()` (components/admin/ConsoleConfirmDialog.tsx): a dialog
 * of the page, named by its question, in the interface's language, whose
 * buttons say what they do. Cancel takes the keyboard; Escape and the backdrop
 * cancel. The browser's prompt took no click from the page, and this dialog
 * opens under the pointer: the second click of a double click on the row's
 * Delete must not land on its confirm button and delete unasked.
 */

const renderDialog = (language: 'en' | 'fr' = 'en') => {
  const onCancel = vi.fn();
  const onConfirm = vi.fn();
  render(
    <LanguageProvider initialLanguage={language}>
      <ConsoleConfirmDialog title="Delete the backup &quot;Nightly&quot;?" confirmLabel="Delete this backup" onCancel={onCancel} onConfirm={onConfirm}>
        <p>It is deleted for good.</p>
      </ConsoleConfirmDialog>
    </LanguageProvider>
  );
  const dialog = screen.getByRole('dialog', { name: 'Delete the backup "Nightly"?' });
  return { dialog, onCancel, onConfirm };
};

describe('ConsoleConfirmDialog', () => {
  it('is a modal dialog named by its question, which says what the action does', () => {
    const { dialog } = renderDialog();
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(within(dialog).getByText('It is deleted for good.')).toBeInTheDocument();
    expect(within(dialog).getAllByRole('button').map((button) => button.textContent)).toEqual(['Cancel', 'Delete this backup']);
  });

  it('gives the keyboard to Cancel, never to the button that acts', async () => {
    const { dialog } = renderDialog();
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus());
  });

  it('names Cancel in the interface\'s language', () => {
    const { dialog } = renderDialog('fr');
    expect(within(dialog).getByRole('button', { name: 'Annuler' })).toBeInTheDocument();
  });

  it('cancels on Cancel, on Escape and on the backdrop, and never acts', () => {
    const { dialog, onCancel, onConfirm } = renderDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(dialog.parentElement as HTMLElement);
    expect(onCancel).toHaveBeenCalledTimes(3);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('acts on a click and on the keyboard\'s click', () => {
    const { dialog, onConfirm } = renderDialog();
    const act = within(dialog).getByRole('button', { name: 'Delete this backup' });
    fireEvent.click(act, { detail: 1 });
    // Enter or Space on a button: a click with no count.
    fireEvent.click(act, { detail: 0 });
    expect(onConfirm).toHaveBeenCalledTimes(2);
  });

  it('ignores the clicks that follow the first click of a double click', () => {
    const { dialog, onCancel, onConfirm } = renderDialog();
    const act = within(dialog).getByRole('button', { name: 'Delete this backup' });
    fireEvent.click(act, { detail: 2 });
    fireEvent.click(act, { detail: 3 });
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();

    // Pressed again after a pause, it acts.
    fireEvent.click(act, { detail: 1 });
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });
});
