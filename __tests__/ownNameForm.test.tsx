import React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import LanguageProvider from '../i18n/LanguageProvider';
import AvatarPicker from '../components/common/AvatarPicker';
import { avatarColorClasses } from '../utils/participantColors';
import { MEMBER_NAME_MAX_LENGTH } from '../utils/memberName.js';
import { en, fr } from '../i18n/messages';
import { effectivePair } from './helpers/tailwindTheme';

/**
 * The person's own name, in the picker of their avatar (AGENTS.md, *Avatars*,
 * "Your own name"): a labelled field and a Save button, judged by the shared
 * rule before anything is sent, one write at a time, and every outcome said
 * in words next to the field.
 */

// What dataService.renameMember throws, translated where it is shown.
const NAME_TAKEN = 'Another member of the team already uses this name.';
const NAME_NOT_SAVED = 'The name could not be saved.';

type PickerProps = Partial<React.ComponentProps<typeof AvatarPicker>>;

const renderPicker = (props: PickerProps = {}, language: 'en' | 'fr' = 'en') => {
  const onRename = props.onRename ?? vi.fn(async (name: string) => name.trim());
  const utils = render(
    <LanguageProvider initialLanguage={language}>
      <AvatarPicker
        open
        onClose={vi.fn()}
        colorClasses={avatarColorClasses('bg-rose-500')}
        initials="LM"
        name="Léa Martin"
        currentAvatarId={null}
        onPick={vi.fn(async () => {})}
        onRename={onRename}
        {...props}
      />
    </LanguageProvider>
  );
  return { ...utils, onRename };
};

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};

const field = (messages = en) => screen.getByRole('textbox', { name: messages['avatars.ownName.label'] });
const saveButton = (messages = en) => screen.getByRole('button', { name: messages['avatars.ownName.save'] });

describe('the own name field of the avatar picker', () => {
  it.each([
    ['en', en],
    ['fr', fr],
  ] as const)('names the dialog for both, and holds the stored name in a labelled field (%s)', (language, messages) => {
    renderPicker({}, language);
    expect(screen.getByRole('dialog', { name: messages['avatars.picker.titleWithName'] })).toBeTruthy();
    expect(field(messages)).toHaveValue('Léa Martin');
    expect(field(messages)).toHaveAttribute('maxlength', String(MEMBER_NAME_MAX_LENGTH));
    expect(field(messages)).toHaveAttribute('autocomplete', 'name');
    expect(saveButton(messages)).toBeTruthy();
  });

  it('is not offered where no screen stores a name: the picker stays the avatar picker', () => {
    renderPicker({ onRename: undefined });
    expect(screen.getByRole('dialog', { name: en['avatars.picker.title'] })).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByText('Léa Martin')).toBeTruthy();
  });

  it('saves the typed name once, says so while it runs and once it is stored, and shows the stored name', async () => {
    const write = deferred<string>();
    const onRename = vi.fn(() => write.promise);
    renderPicker({ onRename });

    fireEvent.change(field(), { target: { value: '  Léa   Dupont ' } });
    fireEvent.click(saveButton());
    fireEvent.click(saveButton());

    // What the shared rule cleaned is what is sent.
    expect(onRename).toHaveBeenCalledTimes(1);
    expect(onRename).toHaveBeenCalledWith('Léa Dupont');
    expect(saveButton()).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText(en['avatars.ownName.saving'])).toBeTruthy();

    await act(async () => { write.resolve('Léa Dupont'); });

    expect(field()).toHaveValue('Léa Dupont');
    expect(screen.getByText(en['avatars.ownName.saved'])).toBeTruthy();
    expect(saveButton()).toHaveAttribute('aria-disabled', 'true');
  });

  it('keeps a name typed while a save runs, and still says the one sent was stored', async () => {
    // The rollout's retries (dataService.renameMember) can keep a save running
    // for seconds, and the field stays open meanwhile: the stored name replaces
    // the field's text only while that text is still what was sent.
    const write = deferred<string>();
    const onRename = vi.fn(() => write.promise);
    renderPicker({ onRename });

    fireEvent.change(field(), { target: { value: 'Léa Dupont' } });
    fireEvent.click(saveButton());
    fireEvent.change(field(), { target: { value: 'Léa Dupont-Martin' } });

    await act(async () => { write.resolve('Léa Dupont'); });

    expect(onRename).toHaveBeenCalledTimes(1);
    expect(field()).toHaveValue('Léa Dupont-Martin');
    expect(screen.getByText(en['avatars.ownName.saved'])).toBeTruthy();
    // The newer name is not stored yet: Save offers it.
    expect(saveButton()).not.toHaveAttribute('aria-disabled', 'true');
  });

  it('saves with Enter from the field, as a form does', async () => {
    const { onRename } = renderPicker();
    fireEvent.change(field(), { target: { value: 'Léa Dupont' } });
    await act(async () => { fireEvent.submit(field().closest('form')!); });
    expect(onRename).toHaveBeenCalledWith('Léa Dupont');
  });

  it('sends nothing while the name is the stored one, its spacing aside', async () => {
    const { onRename } = renderPicker();
    expect(saveButton()).toHaveAttribute('aria-disabled', 'true');
    fireEvent.change(field(), { target: { value: ' Léa  Martin ' } });
    await act(async () => { fireEvent.click(saveButton()); });
    expect(onRename).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it.each([
    ['an empty name', '   ', 'avatars.ownName.empty'],
    ['a name too long', 'a'.repeat(MEMBER_NAME_MAX_LENGTH + 1), 'avatars.ownName.tooLong'],
  ] as const)('refuses %s in words, on the field, without sending it', async (_label, value, key) => {
    const { onRename } = renderPicker();
    fireEvent.change(field(), { target: { value } });
    await act(async () => { fireEvent.click(saveButton()); });

    expect(onRename).not.toHaveBeenCalled();
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(en[key].replace('{max}', String(MEMBER_NAME_MAX_LENGTH)));
    expect(field()).toHaveAttribute('aria-invalid', 'true');
    expect(field().getAttribute('aria-describedby')).toContain(alert.id);
    expect(field()).toHaveFocus();
  });

  it.each([
    ['en', en, NAME_TAKEN, en['errors.nameTaken']],
    ['fr', fr, NAME_TAKEN, fr['errors.nameTaken']],
    ['en', en, NAME_NOT_SAVED, en['errors.nameNotSaved']],
  ] as const)('says why a name was not stored, in the reader\'s language, and keeps what was typed (%s)', async (language, messages, thrown, said) => {
    const onRename = vi.fn(async () => { throw new Error(thrown); });
    renderPicker({ onRename }, language);

    fireEvent.change(field(messages), { target: { value: 'Grace' } });
    await act(async () => { fireEvent.click(saveButton(messages)); });

    expect(screen.getByRole('alert')).toHaveTextContent(said);
    expect(field(messages)).toHaveValue('Grace');
    expect(field(messages)).toHaveAttribute('aria-invalid', 'true');
    expect(saveButton(messages)).not.toHaveAttribute('aria-disabled', 'true');
    // The next attempt starts with nothing said.
    fireEvent.change(field(messages), { target: { value: 'Grace H' } });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(field(messages)).not.toHaveAttribute('aria-invalid');
  });

  it('follows a name stored elsewhere while the field holds the stored one, and keeps a draft being typed', () => {
    const { rerender } = renderPicker();
    const draw = (name: string) => (
      <LanguageProvider initialLanguage="en">
        <AvatarPicker open onClose={vi.fn()} colorClasses={avatarColorClasses('bg-rose-500')} initials="LM" name={name}
          currentAvatarId={null} onPick={vi.fn(async () => {})} onRename={vi.fn(async (value: string) => value)} />
      </LanguageProvider>
    );
    rerender(draw('Léa M.'));
    expect(field()).toHaveValue('Léa M.');
    fireEvent.change(field(), { target: { value: 'Léa D' } });
    rerender(draw('Léa Martin'));
    expect(field()).toHaveValue('Léa D');
  });

  it('cannot save while nothing can be stored, and says so for the name too', async () => {
    const { onRename } = renderPicker({ disabled: true });
    fireEvent.change(field(), { target: { value: 'Léa Dupont' } });
    await act(async () => { fireEvent.click(saveButton()); });
    expect(onRename).not.toHaveBeenCalled();
    expect(saveButton()).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText(en['avatars.picker.unavailableWithName'])).toBeTruthy();
  });

  // Opened from the pencil of the person's own row, the dialog starts on the
  // field; from the avatar, where ModalDialog puts it.
  it('takes the focus on opening only when asked to', () => {
    const { unmount } = renderPicker({ focusName: true });
    expect(field()).toHaveFocus();
    unmount();
    renderPicker();
    expect(field()).not.toHaveFocus();
  });

  // React's strict double run (the development build, which the e2e suite
  // serves) unmounts the dialog's effects once: ModalDialog's cleanup gives
  // the focus back to the opener, after React's `autoFocus` had moved it to
  // the field, and the dialog then focused its first control, the close button.
  it('keeps the focus on the field under React\'s strict double run, opened from a button', async () => {
    const Opener = () => {
      const [open, setOpen] = React.useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>Change my name</button>
          <AvatarPicker open={open} onClose={() => setOpen(false)} colorClasses={avatarColorClasses('bg-rose-500')} initials="LM"
            name="Léa Martin" currentAvatarId={null} onPick={vi.fn(async () => {})} onRename={vi.fn(async (value: string) => value)} focusName />
        </>
      );
    };
    render(<React.StrictMode><LanguageProvider initialLanguage="en"><Opener /></LanguageProvider></React.StrictMode>);
    const opener = screen.getByRole('button', { name: 'Change my name' });
    opener.focus();
    fireEvent.click(opener);
    // ModalDialog moves the focus in on the next animation frame.
    await act(async () => { await new Promise((resolve) => { requestAnimationFrame(() => resolve(undefined)); }); });
    expect(field()).toHaveFocus();
  });

  it('keeps every word on screen at 4.5:1 or more, the error and the confirmation included', async () => {
    const onRename = vi.fn(async () => { throw new Error(NAME_TAKEN); });
    renderPicker({ onRename });
    const dialog = screen.getByRole('dialog');
    const label = within(dialog).getByText(en['avatars.ownName.label']);
    fireEvent.change(field(), { target: { value: 'Grace' } });
    const save = saveButton();
    await act(async () => { fireEvent.click(save); });
    const alert = screen.getByRole('alert');
    for (const element of [label, save, alert, field()]) {
      const pair = effectivePair(element);
      expect(pair.ratio, `${element.textContent || (element as HTMLInputElement).value}: ${pair.fg} on ${pair.bg}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
