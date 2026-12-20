/**
 * The geometry of the Insights charts, in CSS pixels: the axes, the width of
 * a bar, the rounding of its top, how many month labels fit. Pure, so the
 * drawing components only place what these return.
 */

export interface ChartScale {
  min: number;
  max: number;
  ticks: number[];
}

/** ROTI and the opening mood: scored 1 to 5. */
export const ROTI_SCALE: ChartScale = { min: 1, max: 5, ticks: [1, 2, 3, 4, 5] };

/** The impact of closed actions: scored 1 to 3 (types.ts → ActionImpactScore). */
export const IMPACT_SCALE: ChartScale = { min: 1, max: 3, ticks: [1, 2, 3] };

const MAX_STEPS = 5;

/** The smallest round step (1, 2 or 5 times a power of ten) that reaches `top` in at most MAX_STEPS steps. */
const roundStep = (top: number): number => {
  for (let magnitude = 1; ; magnitude *= 10) {
    const found = [1, 2, 5].map((factor) => factor * magnitude).find((candidate) => Math.ceil(top / candidate) <= MAX_STEPS);
    if (found !== undefined) return found;
  }
};

/** A count axis from zero to the first round step at or above the largest value. */
export const countScale = (largest: number): ChartScale => {
  const top = Number.isFinite(largest) && largest > 0 ? Math.ceil(largest) : 1;
  const step = roundStep(top);
  const max = Math.ceil(top / step) * step;
  const ticks: number[] = [];
  for (let tick = 0; tick <= max; tick += step) ticks.push(tick);
  return { min: 0, max, ticks };
};

const MAX_BAR_WIDTH = 16;

/**
 * The width of each of a month's two bars: thin, at most 16px, leaving the
 * 2px gap between them and room between months. Where months are very
 * narrow (years of them), a bar is a hairline rather than a bar that
 * overlaps the next month.
 */
export const barWidth = (slotWidth: number): number =>
  Math.min(MAX_BAR_WIDTH, Math.max(slotWidth >= 6 ? 2 : 1, Math.floor((slotWidth * 0.7 - 2) / 2)));

const round = (value: number) => Math.round(value * 100) / 100;

/** A bar's outline: its top corners rounded (4px, or less on a small bar), its foot square on the baseline. */
export const topRoundedBar = (x: number, y: number, width: number, height: number, radius = 4): string => {
  const r = round(Math.max(0, Math.min(radius, width / 2, height)));
  const [left, top, right, bottom] = [x, y, x + width, y + height].map(round);
  return `M${left},${bottom}V${round(top + r)}A${r},${r} 0 0 1 ${round(left + r)},${top}H${round(right - r)}A${r},${r} 0 0 1 ${right},${round(top + r)}V${bottom}Z`;
};

/** Every how many months a label is written so that labels never run into each other. */
export const labelStride = (slots: number, plotWidth: number, labelWidth = 48): number =>
  Math.max(1, Math.ceil(slots / Math.max(1, Math.floor(plotWidth / labelWidth))));
