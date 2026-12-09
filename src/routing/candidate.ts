import type { Account, ModelRoute, Provider } from '../contracts.ts';
import type { ProviderLoadObservation } from '../load-types.ts';
import type { CreditCounter } from '../quota-credit.ts';
import type { RouteAvailability, RoutingEstimate } from '../routing-types.ts';

export interface Candidate {
    quotaLimited?: true;
    credit?: CreditCounter[];
    route: ModelRoute;
    provider: Provider;
    account: Account;
    groups: string[];
    load?: ProviderLoadObservation;
    estimate?: RoutingEstimate;
    unavailable?: { code: string; reason: string; status: RouteAvailability['status'] };
}
