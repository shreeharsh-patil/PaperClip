import { describe, expect, it } from 'vitest';
import { createPublicPlanCatalog, publicPlanCatalog } from './plans';

describe('Paperclip plans', () => {
  it('keeps existing tools free without implying a paid plan is available', () => {
    expect(publicPlanCatalog.map(({ id, status, checkoutEnabled }) => [id, status, checkoutEnabled]))
      .toEqual([
        ['free', 'available', false],
        ['pro', 'planned', false],
        ['business', 'planned', false],
      ]);
    expect(publicPlanCatalog[0]?.price).toBeNull();
    expect(publicPlanCatalog.slice(1).map((p) => p.price)).toEqual([
      { currency: 'INR', minorUnits: 19_900, period: 'month' },
      { currency: 'INR', minorUnits: 79_900, period: 'month' },
    ]);
  });

  it('keeps price experiments separate from the default catalog', () => {
    const catalog = createPublicPlanCatalog({ pro: 24_900, business: 89_900 });
    expect(catalog[1]?.price?.minorUnits).toBe(24_900);
    expect(catalog[2]?.price?.minorUnits).toBe(89_900);
    expect(publicPlanCatalog[1]?.price?.minorUnits).toBe(19_900);
    expect(catalog.every((p) => !p.checkoutEnabled)).toBe(true);
  });

  it.each([0, -1, 199.9, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])(
    'rejects invalid paise amounts (%s)',
    (invalid) => {
      expect(() => createPublicPlanCatalog({ pro: invalid, business: 79_900 })).toThrow(RangeError);
      expect(() => createPublicPlanCatalog({ pro: 19_900, business: invalid })).toThrow(RangeError);
    },
  );
});
