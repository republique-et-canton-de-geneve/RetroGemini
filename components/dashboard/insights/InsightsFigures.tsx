import React from 'react';
import { useTranslation } from '../../../i18n/I18nContext';
import type { Insights } from './insightsModel';
import { formatAverage, formatCount, formatDays, formatPercent } from './insightsFormat';
import { FIGURE_LIST, FIGURE_TILE, INSIGHTS_SECTION_TITLE } from './insightsLook';

interface FigureProps {
  label: string;
  /** The figure as written, or null when there is not enough to compute it. */
  value: string | null;
  details?: (string | null | false)[];
}

/** One key figure: its label, its value, and what the value counts. A missing value says so in words. */
const Figure: React.FC<FigureProps> = ({ label, value, details = [] }) => {
  const { t } = useTranslation();
  return (
    <div className={FIGURE_TILE}>
      <dt className="text-sm font-medium text-slate-600">{label}</dt>
      <dd className="mt-1 text-2xl font-bold tabular-nums tracking-tight text-slate-900">
        {value ?? (
          <>
            <span aria-hidden="true">{t('insights.figure.noValue')}</span>
            <span className="sr-only">{t('insights.figure.none')}</span>
          </>
        )}
      </dd>
      {details.filter(Boolean).map((detail) => (
        <dd key={detail as string} className="mt-0.5 text-xs text-slate-600">
          {detail}
        </dd>
      ))}
    </div>
  );
};

/** The key figures of the period: the sessions held, then the actions. */
const InsightsFigures: React.FC<{ insights: Insights }> = ({ insights }) => {
  const { t, tp, locale } = useTranslation();
  const { retrospectives, healthChecks, openBoards, participantsPerSession, cardsPerRetrospective, actions } = insights;

  return (
    <div className="space-y-6">
      <section>
        <h3 id="insights-figures-sessions" className={`${INSIGHTS_SECTION_TITLE} mb-3`}>
          {t('insights.figures.sessionsTitle')}
        </h3>
        <dl className={`${FIGURE_LIST} xl:grid-cols-4`}>
          <Figure
            label={t('insights.figure.retrospectives')}
            value={formatCount(retrospectives.held, locale)}
            details={[
              retrospectives.inProgress > 0 && t('insights.figure.inProgress', { count: retrospectives.inProgress }),
              openBoards > 0 && tp('insights.figure.openBoards', openBoards)
            ]}
          />
          <Figure
            label={t('insights.figure.healthChecks')}
            value={formatCount(healthChecks.held, locale)}
            details={[healthChecks.inProgress > 0 && t('insights.figure.inProgress', { count: healthChecks.inProgress })]}
          />
          <Figure
            label={t('insights.figure.participants')}
            value={participantsPerSession ? formatAverage(participantsPerSession.average, locale) : null}
            details={[participantsPerSession && tp('insights.figure.acrossSessions', participantsPerSession.sessions)]}
          />
          <Figure
            label={t('insights.figure.cards')}
            value={cardsPerRetrospective ? formatAverage(cardsPerRetrospective.average, locale) : null}
            details={[
              cardsPerRetrospective && tp('insights.figure.acrossRetrospectives', cardsPerRetrospective.retrospectives)
            ]}
          />
        </dl>
      </section>

      <section>
        <h3 id="insights-figures-actions" className={`${INSIGHTS_SECTION_TITLE} mb-3`}>
          {t('insights.figures.actionsTitle')}
        </h3>
        <dl className={`${FIGURE_LIST} xl:grid-cols-5`}>
          <Figure
            label={t('insights.figure.created')}
            value={formatCount(actions.created, locale)}
            details={[actions.undated > 0 && tp('insights.figure.undated', actions.undated)]}
          />
          <Figure
            label={t('insights.figure.closed')}
            value={formatCount(actions.closed, locale)}
            details={[tp('insights.figure.stillOpen', actions.stillOpen)]}
          />
          <Figure
            label={t('insights.figure.share')}
            value={actions.closedShare == null ? null : formatPercent(actions.closedShare, locale)}
            details={[
              actions.created > 0 &&
                tp('insights.figure.shareDetail', actions.created, { closed: formatCount(actions.closed, locale) })
            ]}
          />
          <Figure
            label={t('insights.figure.median')}
            value={
              actions.medianDaysOpen == null
                ? null
                : tp('insights.figure.days', actions.medianDaysOpen, { days: formatDays(actions.medianDaysOpen, locale) })
            }
            details={[
              tp('insights.figure.medianCount', actions.medianCount),
              actions.medianLeftOut > 0 && tp('insights.figure.medianLeftOut', actions.medianLeftOut)
            ]}
          />
          <Figure
            label={t('insights.figure.stale')}
            value={formatCount(actions.openOver30Days, locale)}
            details={[tp('insights.figure.staleDetail', actions.stillOpen)]}
          />
        </dl>
      </section>
    </div>
  );
};

export default InsightsFigures;
