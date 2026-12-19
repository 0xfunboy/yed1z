export const approvalLevel = {manual:1,automatic:2,full:3} as const;

/** Only an explicit "always" selection creates a grant with a null expiry.
 * Missing values and malformed dates never authorize an action. */
export const fullAccessMinutes = [15, 60, 240, 480, 1440] as const;
export type FullAccessDuration = typeof fullAccessMinutes[number] | 'always';

export function isFullAccessDuration(value: unknown): value is FullAccessDuration {
    return value === 'always' || fullAccessMinutes.some(minutes => value === minutes);
}

export function fullAccessCurrent(expiresAt: unknown): boolean {
    return expiresAt === null || typeof expiresAt === 'string' && Date.parse(expiresAt) > Date.now();
}
