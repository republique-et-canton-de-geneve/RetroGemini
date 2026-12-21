import React from 'react';

/**
 * The facilitator's way to bring a topic into focus in Discuss, in both
 * session types: a retrospective's topic (DiscussPhase.tsx) and a health
 * check's dimension (HealthCheckSession.tsx). See
 * docs/agents/session-shared.md, "One Discuss focus control".
 *
 * It used to be the whole header, a div with a click handler: no keyboard
 * path, no role, and nothing said which topic was open. The title is now a
 * button that says whether its topic is open (`aria-expanded`), named by its
 * own visible words. For the pointer it still covers the whole header: its
 * `::after` is stretched over the nearest positioned ancestor, which the
 * header is (`relative`), so a press anywhere on the header presses it, as
 * before. The header's other controls (a dimension's details, "Move on") sit
 * above it (`relative z-10`) and keep their own press.
 */

interface Props {
  isOpen: boolean;
  onToggle: () => void;
  /** The title's own look; the button adds what makes it one. */
  className: string;
  children: React.ReactNode;
}

const DiscussFocusButton: React.FC<Props> = ({ isOpen, onToggle, className, children }) => (
  <button
    type="button"
    aria-expanded={isOpen}
    onClick={onToggle}
    className={`${className} text-left rounded-sm cursor-pointer after:absolute after:inset-0 after:content-['']`}
  >
    {children}
  </button>
);

export default DiscussFocusButton;
