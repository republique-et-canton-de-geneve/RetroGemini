import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import RetroTipsPanel from '../components/session/RetroTipsPanel';
import { getRetroPhaseDefaultTimerSeconds } from '../components/session/retroTips';

describe('RetroTipsPanel', () => {
  it('shows the current stage purpose and the default brainstorm timer', () => {
    render(
      <RetroTipsPanel
        currentPhase="BRAINSTORM"
        onClose={vi.fn()}
      />
    );

    const currentStage = within(screen.getByTestId('retro-tips-current-stage'));
    expect(screen.getByRole('heading', { name: 'Brainstorm' })).toBeTruthy();
    expect(currentStage.getByText('Purpose')).toBeTruthy();
    expect(currentStage.getByText(/write silently on their own/i)).toBeTruthy();
    // The suggested timebox the 16.0 panel announced, said as a suggestion:
    // the facilitator may have set another duration for the phase (48.0).
    expect(currentStage.getByText('Suggested timebox')).toBeTruthy();
    expect(currentStage.getByText('7 min')).toBeTruthy();
    expect(currentStage.queryByText(/timer resets to/i)).toBeNull();
  });

  it('shows discuss guidance in the compact layout', () => {
    render(
      <RetroTipsPanel
        currentPhase="DISCUSS"
        onClose={vi.fn()}
      />
    );

    const currentStage = within(screen.getByTestId('retro-tips-current-stage'));
    expect(screen.getByRole('heading', { name: 'Discuss' })).toBeTruthy();
    expect(currentStage.getByText(/starting with the ones that received the most votes/i)).toBeTruthy();
    expect(currentStage.getByText('8 min per topic')).toBeTruthy();
    expect(currentStage.queryByText(/timer resets to/i)).toBeNull();
  });

  it('suggests a timebox for every stage it knows, and words the guess for one it does not', () => {
    const { unmount } = render(<RetroTipsPanel currentPhase="GROUP" onClose={vi.fn()} />);
    expect(within(screen.getByTestId('retro-tips-current-stage')).getByText('15 min')).toBeTruthy();
    unmount();

    render(<RetroTipsPanel currentPhase="SOMETHING_NEW" onClose={vi.fn()} />);
    expect(within(screen.getByTestId('retro-tips-current-stage')).getByText('Adjust to team size')).toBeTruthy();
  });

  it('exposes the default timer used when phases change', () => {
    expect(getRetroPhaseDefaultTimerSeconds('BRAINSTORM')).toBe(420);
    expect(getRetroPhaseDefaultTimerSeconds('OPEN_ACTIONS')).toBe(180);
    expect(getRetroPhaseDefaultTimerSeconds('VOTE')).toBe(180);
    expect(getRetroPhaseDefaultTimerSeconds('GROUP')).toBe(900);
    expect(getRetroPhaseDefaultTimerSeconds('DISCUSS')).toBe(480);
    expect(getRetroPhaseDefaultTimerSeconds('CLOSE')).toBe(180);
  });
});
