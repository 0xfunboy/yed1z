import { AppError } from './util.ts';

export const capacityMessage = 'Il provider segnala che il modello è saturo. Attendi qualche minuto o scegli un altro modello.';

export function providerAtCapacity(error: unknown): boolean {
    if (!(error instanceof Error)) return false;
    if (error instanceof AppError) return error.code === 'MODEL_CAPACITY';
    const { status, providerCode, code } = error as Error & { status?: number; providerCode?: string; code?: string };
    return code === 'MODEL_CAPACITY' || status === 503 || status === 529 ||
        /^(overloaded|overloaded_error|model_overloaded|model_capacity_exceeded)$/iu.test(providerCode ?? '') ||
        /\bmodel is currently experiencing high demand\b/iu.test(error.message);
}

export function modelCapacityError(): AppError {
    return new AppError(503, 'MODEL_CAPACITY', capacityMessage);
}
