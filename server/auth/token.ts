import { SignJWT, jwtVerify } from 'jose';
import { env } from '../env.js';

const secret = new TextEncoder().encode(env.jwtSecret);
const ISSUER = 'stockroom';

export interface TokenPayload {
  userId: string;
  companyId: string;
  role: string;
  siteIds: string[];
}

export async function signToken(payload: TokenPayload) {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(ISSUER)
    .setSubject(payload.userId)
    .setIssuedAt()
    .setExpirationTime(env.tokenTtl)
    .sign(secret);
}

export async function readToken(token: string): Promise<TokenPayload> {
  const { payload } = await jwtVerify(token, secret, { issuer: ISSUER });
  return {
    userId: String(payload.userId),
    companyId: String(payload.companyId),
    role: String(payload.role),
    siteIds: (payload.siteIds as string[]) ?? [],
  };
}
