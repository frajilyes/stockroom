const BASE = '/api/v1';

export interface Session {
  token: string;
  fullName: string;
  email: string;
  role: string;
  company: string;
  siteIds: string[];
}

export interface StockCell {
  onHand: number;
  held: number;
  available: number;
}

export interface StockRow {
  colorCode: string;
  colorName: string;
  sizeCode: string;
  sizeSortOrder: number;
  skuId: string;
  skuCode: string;
  bySite: Record<string, StockCell>;
  total: number;
  inTransit: number;
}

export interface StockSite {
  id: string;
  code: string;
  name: string;
  kind: string;
}

export interface StockGrid {
  style: { id: string; code: string; name: string };
  sites: StockSite[];
  rows: StockRow[];
  totals: { onHand: number; inTransit: number };
}

export interface StockChange {
  skuId: string;
  siteId: string;
  skuCode: string;
  styleId: string;
  siteCode: string;
  onHand: number;
  source: string;
  at: string;
}

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init: RequestInit, token?: string): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('content-type', 'application/json');
  if (token) headers.set('authorization', `Bearer ${token}`);

  const response = await fetch(`${BASE}${path}`, { ...init, headers });
  const text = await response.text();
  const body: unknown = text ? JSON.parse(text) : null;

  if (!response.ok) {
    const message =
      body && typeof body === 'object' && 'error' in body
        ? String((body as { error: unknown }).error)
        : response.statusText;
    throw new ApiError(response.status, message);
  }
  return body as T;
}

export async function login(email: string, password: string): Promise<Session> {
  const body = await request<{
    token: string;
    user: {
      fullName: string;
      email: string;
      role: string;
      company: { code: string; name: string };
      siteIds: string[];
    };
  }>('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });

  return {
    token: body.token,
    fullName: body.user.fullName,
    email: body.user.email,
    role: body.user.role,
    company: body.user.company.name,
    siteIds: body.user.siteIds,
  };
}

export function readStock(token: string, styleCode: string): Promise<StockGrid> {
  return request<StockGrid>(`/stock?styleCode=${encodeURIComponent(styleCode)}`, {}, token);
}

export function sellOnePiece(
  token: string,
  input: { skuId: string; siteId: string },
): Promise<{ stockOnHand: number }> {
  return request<{ stockOnHand: number }>(
    '/movements',
    {
      method: 'POST',
      body: JSON.stringify({ ...input, kind: 'SOLD', quantity: -1 }),
    },
    token,
  );
}
