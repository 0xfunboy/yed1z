import { AsyncLocalStorage } from 'node:async_hooks';
import type { ExecutionRequest } from './types.ts';

export const gitProcessRecorder = new AsyncLocalStorage<ExecutionRequest['recordProcess']>();
