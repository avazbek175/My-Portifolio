/**
 * Typed fetch wrapper for the CMS API with CSRF support.
 */

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

const META_ENV = (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env;
const API_BASE = (META_ENV?.VITE_API_BASE_URL ?? '').replace(/\/$/, '');

let csrfToken: string | null = null;

export const setCsrfToken = (token: string | null): void => {
  csrfToken = token;
};

export const getCsrfToken = (): string | null => csrfToken;

export const apiUrl = (path: string): string => `${API_BASE}${path}`;

export type ApiRequestOptions = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
  headers?: HeadersInit;
};

export const apiFetch = async <T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> => {
  const method = options.method ?? 'GET';
  const headers = new Headers(options.headers);

  let body: BodyInit | undefined;
  if (options.body !== undefined) {
    if (options.body instanceof FormData) {
      body = options.body;
    } else {
      headers.set('content-type', 'application/json');
      body = JSON.stringify(options.body);
    }
  }

  if (!SAFE_METHODS.has(method) && csrfToken) {
    headers.set('x-csrf-token', csrfToken);
  }

  const response = await fetch(apiUrl(path), {
    method,
    headers,
    body,
    credentials: 'include',
    signal: options.signal,
  });

  if (response.status === 204) return undefined as T;

  const text = await response.text();
  const contentType = response.headers.get('content-type') ?? '';
  const isJson = contentType.includes('application/json');

  let data: unknown = null;
  if (text) {
    if (isJson) {
      try {
        data = JSON.parse(text) as unknown;
      } catch {
        data = null;
      }
    } else {
      // Non-JSON body (e.g. a hosting/proxy error page). Keep a short, safe
      // snippet for debugging instead of throwing a JSON parsing exception.
      data = { error: { code: 'invalid_response', message: text.slice(0, 200) } };
    }
  }

  if (!response.ok) {
    const error = (data as { error?: { code?: string; message?: string; details?: unknown } })
      ?.error;
    throw new ApiError(
      response.status,
      error?.code ?? 'request_failed',
      error?.message ?? response.statusText ?? 'Request failed',
      error?.details,
    );
  }

  if (text && !isJson) {
    throw new ApiError(
      response.status,
      'invalid_response',
      'The server returned an unexpected response',
    );
  }

  return data as T;
};

class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export { ApiError };
