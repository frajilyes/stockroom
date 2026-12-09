import type { NextFunction, Request, Response } from 'express';
import { readToken, type TokenPayload } from '../auth/token.js';
import { forbidden, HttpError } from './errors.js';

declare module 'express-serve-static-core' {
  interface Request {
    user?: TokenPayload;
  }
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const header = req.header('authorization') ?? '';
    const [scheme, token] = header.split(' ');
    if (scheme?.toLowerCase() !== 'bearer' || !token) {
      throw new HttpError(401, 'Missing token');
    }
    req.user = await readToken(token);
    next();
  } catch (error) {
    next(error instanceof HttpError ? error : new HttpError(401, 'Invalid token'));
  }
}

export const requireRole =
  (...roles: string[]) =>
  (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(new HttpError(401, 'Not authenticated'));
    if (!roles.includes(req.user.role)) {
      return next(forbidden(`This role (${req.user.role}) cannot perform this operation`));
    }
    next();
  };

export function assertSiteAccess(req: Request, siteId: string) {
  if (!req.user) throw new HttpError(401, 'Not authenticated');
  if (!req.user.siteIds.includes(siteId)) {
    throw forbidden('You are not assigned to this site');
  }
}
