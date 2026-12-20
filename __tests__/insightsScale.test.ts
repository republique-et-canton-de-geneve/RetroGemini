import { describe, expect, it } from 'vitest';
import {
  barWidth,
  countScale,
  IMPACT_SCALE,
  labelStride,
  ROTI_SCALE,
  topRoundedBar
} from '../components/dashboard/insights/insightsScale';

/**
 * The geometry of the Insights charts: a count axis that ends on a round
 * number, bars that stay thin, month labels that never overlap.
 */

describe('the axes', () => {
  it('draws the ROTI and the mood on their 1-to-5 scale, the impact on its 1-to-3 scale', () => {
    expect(ROTI_SCALE).toEqual({ min: 1, max: 5, ticks: [1, 2, 3, 4, 5] });
    expect(IMPACT_SCALE).toEqual({ min: 1, max: 3, ticks: [1, 2, 3] });
  });

  it('ends a count axis on a round step at or above the largest value, in at most five steps', () => {
    expect(countScale(0)).toEqual({ min: 0, max: 1, ticks: [0, 1] });
    expect(countScale(2)).toEqual({ min: 0, max: 2, ticks: [0, 1, 2] });
    expect(countScale(5)).toEqual({ min: 0, max: 5, ticks: [0, 1, 2, 3, 4, 5] });
    expect(countScale(7)).toEqual({ min: 0, max: 8, ticks: [0, 2, 4, 6, 8] });
    expect(countScale(23)).toEqual({ min: 0, max: 25, ticks: [0, 5, 10, 15, 20, 25] });
    expect(countScale(130).max).toBe(150);
  });

  it('reads a broken largest value as no value', () => {
    expect(countScale(Number.NaN)).toEqual({ min: 0, max: 1, ticks: [0, 1] });
    expect(countScale(-3)).toEqual({ min: 0, max: 1, ticks: [0, 1] });
  });
});

describe('the bars', () => {
  it('keeps a bar between 2 and 16 pixels wide, two of them and their gaps within a month', () => {
    expect(barWidth(200)).toBe(16);
    expect(barWidth(30)).toBe(9);
    expect(barWidth(8)).toBe(2);
    for (const slot of [12, 20, 37, 64]) expect(2 * barWidth(slot) + 2).toBeLessThanOrEqual(slot);
  });

  it('rounds the top of a bar and keeps its foot square on the baseline', () => {
    expect(topRoundedBar(10, 20, 12, 40)).toBe('M10,60V24A4,4 0 0 1 14,20H18A4,4 0 0 1 22,24V60Z');
    // A bar lower than its rounding is rounded by its own height.
    expect(topRoundedBar(0, 0, 12, 2)).toBe('M0,2V2A2,2 0 0 1 2,0H10A2,2 0 0 1 12,2V2Z');
  });
});

describe('the month labels', () => {
  it('labels every month while they fit, and every second or third one when they do not', () => {
    expect(labelStride(7, 500)).toBe(1);
    expect(labelStride(13, 500)).toBe(2);
    expect(labelStride(13, 260)).toBe(3);
    expect(labelStride(1, 10)).toBe(1);
  });
});
