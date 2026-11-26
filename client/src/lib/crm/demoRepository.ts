import { DEMO_CUSTOMERS, DEMO_OPPORTUNITIES, DEMO_ORDER_SCENARIO } from "./fixtures";
import type { DemoCustomer, DemoOpportunity, DemoOrderScenario } from "./model";

export type CrmSnapshot = {
  customers: DemoCustomer[];
  opportunities: DemoOpportunity[];
  orderScenario: DemoOrderScenario;
};

/** Adapter contract for the CRM client; a PocketBase adapter can replace this later. */
export interface CrmRepository {
  loadSnapshot(): CrmSnapshot;
}

/**
 * Session-only fixtures. There is no remote connection or durable persistence.
 * Copy mutable arrays so local UI interactions never edit the shared source fixtures.
 */
export const demoCrmRepository: CrmRepository = {
  loadSnapshot: () => ({
    customers: DEMO_CUSTOMERS.map(customer => ({ ...customer, tags: [...customer.tags] })),
    opportunities: DEMO_OPPORTUNITIES.map(opportunity => ({ ...opportunity })),
    orderScenario: { ...DEMO_ORDER_SCENARIO },
  }),
};
