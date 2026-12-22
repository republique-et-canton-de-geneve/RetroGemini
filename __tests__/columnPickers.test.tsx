import React, { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ColorPicker } from '../components/ColorPicker';
import { IconPicker } from '../components/IconPicker';
import ModalDialog from '../components/common/ModalDialog';

/**
 * The template editors' two pickers say which colour and which icon a column
 * has as a state, not only by a ring or a border (WCAG 4.1.2; AGENTS.md,
 * *Accessibility*: a button that selects one option among several carries
 * `aria-pressed`), and a colour swatch is named by its colour in words, never
 * by its hex code.
 */

const swatches = () => screen.getAllByRole('button').filter((button) => button.hasAttribute('style'));
const pressed = (buttons: HTMLElement[]) => buttons.filter((button) => button.getAttribute('aria-pressed') === 'true');

describe('the colour picker', () => {
  it('presses the chosen colour, and only it, whatever case its code is stored in', () => {
    for (const stored of ['#dc2626', '#DC2626']) {
      const view = render(<ColorPicker initialColor={stored} onChange={vi.fn()} />);
      expect(swatches()).toHaveLength(17);
      expect(swatches().every((swatch) => swatch.hasAttribute('aria-pressed'))).toBe(true);
      expect(pressed(swatches()).map((swatch) => swatch.getAttribute('aria-label'))).toEqual(['Red']);
      view.unmount();
    }
  });

  it('presses none for a colour the palette does not offer', () => {
    render(<ColorPicker initialColor="#6366F1" onChange={vi.fn()} />);
    expect(pressed(swatches())).toEqual([]);
  });

  it('names every swatch by its colour in words, never by its code', () => {
    render(<ColorPicker initialColor="#dc2626" onChange={vi.fn()} />);
    const names = swatches().map((swatch) => swatch.getAttribute('aria-label'));
    expect(names).toEqual([
      'Red', 'Rose', 'Pink', 'Fuchsia', 'Purple', 'Violet', 'Indigo', 'Blue', 'Sky blue',
      'Cyan', 'Teal', 'Emerald', 'Green', 'Lime', 'Yellow', 'Orange', 'Slate grey',
    ]);
    for (const swatch of swatches()) expect(swatch.getAttribute('title')).toBe(swatch.getAttribute('aria-label'));
  });

  it('moves the press to the colour picked', () => {
    const onChange = vi.fn();
    render(<ColorPicker initialColor="#dc2626" onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Teal' }));
    expect(onChange).toHaveBeenCalledWith('#0d9488');
    expect(pressed(swatches()).map((swatch) => swatch.getAttribute('aria-label'))).toEqual(['Teal']);
  });
});

// Both template editors draw the pickers inside a dialog (the new
// retrospective's custom template, Settings' "Create Retro Template"), which
// listens for Escape on the document: the first Escape is the open picker's.
const PickerInDialog: React.FC<{ kind: 'colour' | 'icon'; onDialogClose: () => void }> = ({ kind, onDialogClose }) => {
  const [open, setOpen] = useState(true);
  return (
    <ModalDialog label="Template" onClose={onDialogClose}>
      <button type="button">Pick</button>
      {open && (kind === 'colour'
        ? <ColorPicker onChange={vi.fn()} onClose={() => setOpen(false)} />
        : <IconPicker onChange={vi.fn()} onClose={() => setOpen(false)} />)}
    </ModalDialog>
  );
};

describe('Escape with a picker open in a dialog', () => {
  it.each(['colour', 'icon'] as const)('closes the %s picker and leaves the dialog open, which the next Escape closes', (kind) => {
    const onDialogClose = vi.fn();
    render(<PickerInDialog kind={kind} onDialogClose={onDialogClose} />);
    const close = `Close the ${kind} picker`;
    expect(screen.getByRole('button', { name: close })).toBeInTheDocument();

    // From the dialog's own button too, where a click on the picker's leaves the focus.
    screen.getByRole('button', { name: 'Pick' }).focus();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('button', { name: close })).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Template' })).toBeInTheDocument();
    expect(onDialogClose).not.toHaveBeenCalled();

    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(onDialogClose).toHaveBeenCalledTimes(1);
  });

  it('takes no key from a picker that cannot close', () => {
    const onDialogClose = vi.fn();
    render(<ModalDialog label="Template" onClose={onDialogClose}><ColorPicker onChange={vi.fn()} /></ModalDialog>);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(onDialogClose).toHaveBeenCalledTimes(1);
  });
});

describe('the icon picker', () => {
  const tiles = () => screen.getAllByRole('button', { name: /^Choose the .+ icon$/ });

  it('presses the chosen icon, and only it, and moves the press to the icon picked', () => {
    render(<IconPicker initialIcon="star" onChange={vi.fn()} />);
    expect(tiles().every((tile) => tile.hasAttribute('aria-pressed'))).toBe(true);
    expect(pressed(tiles()).map((tile) => tile.getAttribute('aria-label'))).toEqual(['Choose the star icon']);

    fireEvent.click(screen.getByRole('button', { name: 'Choose the lightbulb icon' }));
    expect(pressed(tiles()).map((tile) => tile.getAttribute('aria-label'))).toEqual(['Choose the lightbulb icon']);
  });
});
