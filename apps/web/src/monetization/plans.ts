export const paidPlanIds = ['pro', 'business'] as const;

export type PaidPlanId = (typeof paidPlanIds)[number];
export type SuggestedPrices = Readonly<Record<PaidPlanId, number>>;

type FreePlan = {
  readonly id: 'free';
  readonly name: 'Paperclip Free';
  readonly status: 'available';
  readonly checkoutEnabled: false;
  readonly price: null;
  readonly benefits: readonly string[];
};

type ProposedPaidPlan = {
  readonly id: PaidPlanId;
  readonly name: string;
  readonly status: 'planned';
  readonly checkoutEnabled: false;
  readonly price: { readonly currency: 'INR'; readonly minorUnits: number; readonly period: 'month' };
  readonly proposedBenefits: readonly string[];
};

export type PublicPlan = FreePlan | ProposedPaidPlan;

const defaultPrices = {
  pro: 19_900,
  business: 79_900,
} as const satisfies SuggestedPrices;

const proposedOffers = {
  pro: {
    name: 'Paperclip Pro',
    proposedBenefits: [
      'Reusable processing presets',
      'More batch-processing and document workflows',
      'Premium editable templates',
    ],
  },
  business: {
    name: 'Paperclip Business',
    proposedBenefits: [
      'Shared team templates and workspace controls',
      'Organization branding',
      'Metered API access',
    ],
  },
} as const satisfies Record<PaidPlanId, Pick<ProposedPaidPlan, 'name' | 'proposedBenefits'>>;

/** Public proposal only. Never use this catalog to bill users or authorize access. */
export function createPublicPlanCatalog(prices: SuggestedPrices = defaultPrices): readonly PublicPlan[] {
  const paid = paidPlanIds.map((id): ProposedPaidPlan => {
    const amount = prices[id];
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      throw new RangeError(`Suggested price for ${id} must be a positive integer in paise.`);
    }
    return {
      id,
      ...proposedOffers[id],
      status: 'planned',
      checkoutEnabled: false,
      price: { currency: 'INR', period: 'month', minorUnits: amount },
    };
  });

  return [
    {
      id: 'free',
      name: 'Paperclip Free',
      status: 'available',
      checkoutEnabled: false,
      price: null,
      benefits: ['No account required for existing tools', 'Browser-local file processing'],
    },
    ...paid,
  ];
}

export const publicPlanCatalog = createPublicPlanCatalog();
