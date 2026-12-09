import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export const notFound = (what: string) => new HttpError(404, `${what} introuvable`);
export const forbidden = (why: string) => new HttpError(403, why);
export const unprocessable = (why: string, details?: unknown) =>
  new HttpError(422, why, details);

const SQLSTATE: Record<string, { status: number; name: string }> = {
  '23514': { status: 422, name: 'check_violation' },
  '23001': { status: 409, name: 'restrict_violation' },
  '22023': { status: 422, name: 'invalid_parameter_value' },
  '23503': { status: 422, name: 'foreign_key_violation' },
  '23505': { status: 409, name: 'unique_violation' },
  P0002: { status: 404, name: 'no_data_found' },
};

function fromDatabase(error: unknown) {
  const err = error as {
    code?: string;
    message?: string;
    meta?: { driverAdapterError?: { message?: string } };
  };
  if (err?.code !== 'P2010') return null;

  const sqlstate = /Code: `([A-Z0-9]+)`/.exec(err.message ?? '')?.[1];
  const known = sqlstate ? SQLSTATE[sqlstate] : undefined;

  const message =
    err.meta?.driverAdapterError?.message ??
    /Message: `([^`]+)`/.exec(err.message ?? '')?.[1] ??
    'Regle du grand livre violee';

  return {
    status: known?.status ?? 422,
    body: { error: message.split('\n')[0], rule: known?.name ?? sqlstate ?? null },
  };
}

export function errorHandler(
  error: unknown, _req: Request, res: Response, _next: NextFunction,
) {
  if (error instanceof ZodError) {
    res.status(400).json({ error: 'Requete invalide', details: error.issues });
    return;
  }

  if (error instanceof HttpError) {
    res.status(error.status).json({ error: error.message, details: error.details });
    return;
  }

  const fromDb = fromDatabase(error);
  if (fromDb) {
    res.status(fromDb.status).json(fromDb.body);
    return;
  }

  console.error(error);
  res.status(500).json({ error: 'Erreur interne' });
}
