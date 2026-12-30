/**
 * LifeSnap plans (approved by Robson on 2026-12-17). Prices live in the Play Console; the server
 * only knows each product's monthly AI allowance.
 *
 * | Plan    | Play product id      | Analyses / month | Price (US$/month) |
 * |---------|----------------------|------------------|-------------------|
 * | Basic   | lifesnap_basic       | 100              | 2.99              |
 * | Pleno   | lifesnap_pleno       | 300              | 4.99              |
 * | Gold    | lifesnap_gold        | 750              | 9.99              |
 * | Família | lifesnap_familia     | 750 shared, up to 4 members | 7.99   |
 * |  + extra member add-on | lifesnap_familia_membro | +150 and +1 member each | 1.99 |
 * | Avulso  | lifesnap_avulsa_1 / lifesnap_avulsa_10 (one-time) | 1 / 10 credits | 0.02 / 0.15 |
 */

export type PlanId = 'basic' | 'pleno' | 'gold' | 'familia' | 'reviewer';

export interface PlanDefinition {
  id: PlanId;
  productId: string;
  monthlyQuota: number;
  /** Family plans only: members (owner included) that share the allowance. */
  includedMembers?: number;
}

/** People (owner included) covered by the Família plan before add-ons. */
export const FAMILY_INCLUDED_MEMBERS = 4;

export const PLANS: Record<string, PlanDefinition> = {
  lifesnap_basic: { id: 'basic', productId: 'lifesnap_basic', monthlyQuota: 100 },
  lifesnap_pleno: { id: 'pleno', productId: 'lifesnap_pleno', monthlyQuota: 300 },
  lifesnap_gold: { id: 'gold', productId: 'lifesnap_gold', monthlyQuota: 750 },
  lifesnap_familia: { id: 'familia', productId: 'lifesnap_familia', monthlyQuota: 750, includedMembers: FAMILY_INCLUDED_MEMBERS }
};

export const FAMILY_EXTRA_MEMBER_PRODUCT = 'lifesnap_familia_membro';
export const FAMILY_EXTRA_MEMBER_QUOTA = 150;

/** Reviewer access (Play Console review) behaves like Pleno. */
export const REVIEWER_PLAN: PlanDefinition = { id: 'reviewer', productId: 'reviewer_access', monthlyQuota: 300 };

/** One-time ("pay as you go") products and the credits each one grants. */
export const CREDIT_PRODUCTS: Record<string, number> = {
  lifesnap_avulsa_1: 1,
  lifesnap_avulsa_10: 10
};

/** Days of a plan bought in Aptoide, which has no automatic renewal yet. */
export const PASS_DAYS = 30;

/** One-time products of the Aptoide edition (created in Aptoide Connect, never in the Play Console). */
export const APTOIDE_PASSES: Record<string, PlanDefinition> = {
  lifesnap_basic_30d: PLANS.lifesnap_basic,
  lifesnap_pleno_30d: PLANS.lifesnap_pleno,
  lifesnap_gold_30d: PLANS.lifesnap_gold
};

export const SUBSCRIPTION_PRODUCT_IDS = [...Object.keys(PLANS), FAMILY_EXTRA_MEMBER_PRODUCT];

export function planForProduct(productId: string | null | undefined): PlanDefinition | null {
  if (!productId) return null;
  if (productId === REVIEWER_PLAN.productId) return REVIEWER_PLAN;
  return PLANS[productId] ?? null;
}

/** Monthly allowance and member cap of a plan with `extraMembers` add-ons. */
export function allowanceFor(plan: PlanDefinition, extraMembers = 0): { monthlyQuota: number; maxMembers: number } {
  if (plan.id !== 'familia') return { monthlyQuota: plan.monthlyQuota, maxMembers: 1 };
  const extras = Math.max(0, Math.floor(extraMembers));
  return {
    monthlyQuota: plan.monthlyQuota + extras * FAMILY_EXTRA_MEMBER_QUOTA,
    maxMembers: (plan.includedMembers ?? 1) + extras
  };
}

/** Calendar month in Brazil time, e.g. "2026-12". Allowances reset on the 1st. */
export const quotaMonth = (now: number) =>
  new Date(now).toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' }).slice(0, 7);
