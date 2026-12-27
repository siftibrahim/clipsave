import { auth } from './firebase';

export type PromotionGoal = 'video_views' | 'subscribers';
export type PromotionPackageId = 'starter' | 'growth' | 'pro' | 'viral';
export type PromotionPaymentMethod = 'bkash' | 'nagad' | 'rocket';
export type PromotionStatus = 'pending' | 'active' | 'paused' | 'completed' | 'rejected';

export interface PromotionPackage {
  id: PromotionPackageId;
  label: string;
  amountBdt: number;
  targetImpressions: number;
}

export interface PromotionPaymentConfig {
  enabled: boolean;
  bkashNumber: string;
  nagadNumber: string;
  rocketNumber: string;
  updatedAtMs: number;
}

export interface PromotionCampaign {
  promoId: string;
  ownerUid: string;
  channelName: string;
  goal: PromotionGoal;
  targetVideoId: string;
  targetVideoTitle: string;
  packageId: PromotionPackageId;
  amountBdt: number;
  targetImpressions: number;
  deliveredImpressions: number;
  clicks: number;
  subsGained: number;
  paymentMethod: PromotionPaymentMethod;
  senderPhone: string;
  trxId: string;
  status: PromotionStatus;
  adminNote: string;
  createdAtMs: number;
  updatedAtMs: number;
  reviewedAtMs?: number;
  completedAtMs?: number;
}

export interface PromotionAdminSummary {
  pending: number;
  active: number;
  paused: number;
  completed: number;
  rejected: number;
  revenueBdt: number;
}

export const PROMOTION_PACKAGES: PromotionPackage[] = [
  { id: 'starter', label: 'Starter', amountBdt: 100, targetImpressions: 1000 },
  { id: 'growth', label: 'Growth', amountBdt: 500, targetImpressions: 6000 },
  { id: 'pro', label: 'Pro', amountBdt: 1000, targetImpressions: 15000 },
  { id: 'viral', label: 'Viral', amountBdt: 2500, targetImpressions: 40000 },
];

async function getBearerToken(overrideToken?: string | null): Promise<string | null> {
  if (overrideToken) return overrideToken;
  if (!auth.currentUser) return null;
  try {
    return await auth.currentUser.getIdToken();
  } catch {
    return null;
  }
}

async function promoRequest<T>(
  url: string,
  options: { method?: string; body?: unknown; token?: string | null } = {}
): Promise<T> {
  const token = await getBearerToken(options.token);
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';

  const resp = await fetch(url, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    cache: 'no-store',
  });
  const data = (await resp.json().catch(() => ({}))) as { error?: string } & T;
  if (!resp.ok) {
    throw new Error(data.error || `Request failed (${resp.status})`);
  }
  return data;
}

export async function fetchPromotionConfig(): Promise<{
  config: PromotionPaymentConfig;
  packages: PromotionPackage[];
}> {
  return promoRequest<{ config: PromotionPaymentConfig; packages: PromotionPackage[] }>(
    '/api/promotions/config'
  );
}

export async function fetchMyPromotions(): Promise<PromotionCampaign[]> {
  const res = await promoRequest<{ campaigns: PromotionCampaign[] }>('/api/promotions/me');
  return Array.isArray(res.campaigns) ? res.campaigns : [];
}

export async function createPromotion(payload: {
  goal: PromotionGoal;
  targetVideoId?: string;
  targetVideoTitle?: string;
  channelName?: string;
  packageId: PromotionPackageId;
  paymentMethod: PromotionPaymentMethod;
  senderPhone: string;
  trxId: string;
}): Promise<PromotionCampaign> {
  const res = await promoRequest<{ campaign: PromotionCampaign }>('/api/promotions', {
    method: 'POST',
    body: payload,
  });
  return res.campaign;
}

export async function toggleMyPromotion(promoId: string): Promise<PromotionCampaign> {
  const res = await promoRequest<{ campaign: PromotionCampaign }>(
    `/api/promotions/${encodeURIComponent(promoId)}/toggle`,
    { method: 'PATCH' }
  );
  return res.campaign;
}

export async function fetchAdminPromotions(adminToken?: string | null): Promise<{
  campaigns: PromotionCampaign[];
  config: PromotionPaymentConfig;
  summary: PromotionAdminSummary;
}> {
  return promoRequest<{
    campaigns: PromotionCampaign[];
    config: PromotionPaymentConfig;
    summary: PromotionAdminSummary;
  }>('/api/admin/promotions', { token: adminToken });
}

export async function updatePromotionConfig(
  patch: Partial<Pick<PromotionPaymentConfig, 'enabled' | 'bkashNumber' | 'nagadNumber' | 'rocketNumber'>>,
  adminToken?: string | null
): Promise<PromotionPaymentConfig> {
  const res = await promoRequest<{ config: PromotionPaymentConfig }>('/api/admin/promotions/config', {
    method: 'PATCH',
    body: patch,
    token: adminToken,
  });
  return res.config;
}

export async function reviewAdminPromotion(
  promoId: string,
  action: 'approve' | 'pause' | 'resume' | 'reject' | 'complete',
  adminToken?: string | null,
  adminNote?: string
): Promise<PromotionCampaign> {
  const res = await promoRequest<{ campaign: PromotionCampaign }>(
    `/api/admin/promotions/${encodeURIComponent(promoId)}`,
    {
      method: 'PATCH',
      body: { action, ...(adminNote !== undefined ? { adminNote } : {}) },
      token: adminToken,
    }
  );
  return res.campaign;
}
