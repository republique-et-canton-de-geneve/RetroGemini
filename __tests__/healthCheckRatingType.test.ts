import { describe, expect, expectTypeOf, it } from 'vitest';
import type { HealthCheckRating, HealthCheckSession } from '../types';

/**
 * `HealthCheckRating` described a rating as `{ odimensionId, rating, comment }`
 * — a misspelt id field that nothing ever read or wrote, and a required
 * rating a comment-only entry does not have — while the session typed its
 * ratings with a second, inline shape. One type now says what is stored:
 * `ratings[userId][dimensionId]` is `{ rating?, comment? }`, the dimension
 * being the key. The assertions are checked by `npm run type-check`.
 */
describe('HealthCheckRating', () => {
  it('is the shape a stored rating has, and the one the session’s ratings use', () => {
    expectTypeOf<HealthCheckRating>().toEqualTypeOf<{ rating?: number; comment?: string }>();
    expectTypeOf<HealthCheckSession['ratings'][string][string]>().toEqualTypeOf<HealthCheckRating>();

    const commentOnly: HealthCheckRating = { comment: 'Too many meetings' };
    expect(commentOnly).not.toHaveProperty('odimensionId');
  });
});
