import React, { useEffect } from 'react';
import { useTranslation } from '../../i18n/I18nContext';
import type { User } from '../../types';
import { sessionFacilitatorIdOf, sessionRoleOf } from '../../utils/sessionFacilitator.js';
import SessionFacilitatorBand, { FacilitatorBandViewer } from './SessionFacilitatorBand';
import SessionFacilitatorDialog from './SessionFacilitatorDialog';
import { facilitatorChoices, facilitatorNameOf } from './sessionFacilitatorChoices';

/**
 * Who facilitates this session, as both session screens draw it (51.0,
 * *Session-shared*): the band under the header, and "Who facilitates this
 * session?" while it is open. The screen holds whether the dialog is open,
 * because the participants panel opens it too, and writes the choice through
 * its own `updateSession` (`onChoose`); everything else is decided here, once.
 */

interface Props {
  /** The session as the screen holds it: read through `sessionFacilitatorIdOf`. */
  session: { facilitatorId?: string | null; leftUsers?: string[] } | undefined;
  /** The people the screen lists (its `getParticipants`). */
  participants: readonly User[];
  /** The team's members, for those who have not joined the session yet. */
  roster: readonly User[];
  currentUser: User;
  isLive: boolean;
  chooserOpen: boolean;
  /** The screen's own state setter: the panel opens the dialog too. */
  onChooserOpenChange: (open: boolean) => void;
  /** Writes the session's `facilitatorId`: a member id, or null for the team's facilitator. */
  onChoose: (facilitatorId: string | null) => void;
}

const SessionFacilitation: React.FC<Props> = ({
  session,
  participants,
  roster,
  currentUser,
  isLive,
  chooserOpen,
  onChooserOpenChange,
  onChoose
}) => {
  const { locale } = useTranslation();
  const facilitatorId = sessionFacilitatorIdOf(session);
  const role = sessionRoleOf({ session, userId: currentUser.id, teamRole: currentUser.role });
  const mayChoose = role !== 'participant';
  const viewer: FacilitatorBandViewer =
    facilitatorId && facilitatorId === currentUser.id ? 'named' : role === 'team-facilitator' ? 'team-facilitator' : 'participant';

  // The right to choose can go while the dialog is open (the team's
  // facilitator took the session back): the dialog goes with it, and does not
  // come back by itself should the right return.
  useEffect(() => {
    if (chooserOpen && !mayChoose) onChooserOpenChange(false);
  }, [chooserOpen, mayChoose, onChooserOpenChange]);

  const close = () => onChooserOpenChange(false);
  const choose = (next: string | null) => {
    onChoose(next);
    close();
  };

  return (
    <>
      <SessionFacilitatorBand
        named={!!facilitatorId}
        viewer={viewer}
        facilitatorName={facilitatorNameOf(facilitatorId, participants, roster)}
        disabled={!isLive}
        onHandOver={() => onChooserOpenChange(true)}
        onTakeBack={() => onChoose(null)}
      />
      {chooserOpen && mayChoose && (
        <SessionFacilitatorDialog
          choices={facilitatorChoices({
            participants,
            roster,
            leftUserIds: session?.leftUsers,
            facilitatorId,
            viewerId: currentUser.id,
            locale
          })}
          facilitatorId={facilitatorId}
          viewerIsNamed={viewer === 'named'}
          disabled={!isLive}
          onChoose={choose}
          onClose={close}
        />
      )}
    </>
  );
};

export default SessionFacilitation;
