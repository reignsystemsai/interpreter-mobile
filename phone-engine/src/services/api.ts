import { getPhoneConfiguration } from '../config/runtime';
import { getSupabase } from './supabase';

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'ApiError';
  }
}

export async function authenticatedRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const { appId, apiBaseUrl } = getPhoneConfiguration();
  if (!apiBaseUrl) throw new Error('The shared phone API is not configured.');
  const { data: { session } } = await getSupabase().auth.getSession();
  if (!session) throw new Error('Verify your phone number first.');
  const headers = new Headers(init?.headers);
  headers.set('Accept', 'application/json');
  headers.set('Content-Type', 'application/json');
  headers.set('X-Phone-App-Id', appId);
  headers.set('Authorization', `Bearer ${session.access_token}`);
  const url = new URL(`${apiBaseUrl.replace(/\/+$/, '')}/api/phone/v1${path}`);
  url.searchParams.set('appId', appId);
  const response = await fetch(url.toString(), { ...init, headers });
  if (response.status === 204) return undefined as T;
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(payload?.error || `Request failed (${response.status}).`, response.status);
  return payload as T;
}
