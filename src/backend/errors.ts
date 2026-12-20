import type { ErrorCode } from '../shared/types';

export class AppError extends Error {
  constructor(public code: ErrorCode, message: string) {
    super(message);
  }
}

export class UpstreamError extends AppError {
  constructor(message: string, public status?: number) {
    super('UPSTREAM_ERROR', message);
  }
}
