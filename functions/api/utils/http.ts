export type HttpResponseInit = ResponseInit | number;

function normalizeInit(init?: HttpResponseInit): ResponseInit {
  if (typeof init === 'number') {
    return { status: init };
  }
  return init || {};
}

function withHeaders(init: ResponseInit, headers: HeadersInit): ResponseInit {
  const merged = new Headers(init.headers);
  const additional = new Headers(headers);
  for (const [key, value] of additional.entries()) {
    merged.set(key, value);
  }
  return { ...init, headers: merged };
}

export function jsonResponse(body: unknown, init?: HttpResponseInit) {
  const normalized = normalizeInit(init);
  const finalInit = withHeaders(normalized, {
    'Content-Type': 'application/json; charset=utf-8',
  });
  return new Response(JSON.stringify(body), finalInit);
}

export function noStoreJsonResponse(body: unknown, init?: HttpResponseInit) {
  const normalized = normalizeInit(init);
  const finalInit = withHeaders(normalized, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    Pragma: 'no-cache',
  });
  return new Response(JSON.stringify(body), finalInit);
}

export function textResponse(body: string, init?: HttpResponseInit) {
  const normalized = normalizeInit(init);
  const finalInit = withHeaders(normalized, {
    'Content-Type': 'text/plain; charset=utf-8',
  });
  return new Response(body, finalInit);
}

export class HttpError extends Error {
  status: number;
  details?: unknown;

  constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.details = details;
  }
}

export function errorResponse(status: number, message: string, details?: unknown) {
  const base = {
    success: false,
    error: message,
  } as Record<string, unknown>;

  if (details && typeof details === 'object' && !Array.isArray(details)) {
    return noStoreJsonResponse({ ...base, ...(details as Record<string, unknown>) }, { status });
  }

  if (typeof details !== 'undefined') {
    return noStoreJsonResponse({ ...base, details }, { status });
  }

  return noStoreJsonResponse(base, { status });
}

export function unknownErrorToResponse(err: unknown): Response {
  if (err instanceof HttpError) {
    return errorResponse(err.status, err.message, err.details);
  }

  if (err instanceof Error) {
    return errorResponse(500, err.message);
  }

  return errorResponse(500, String(err));
}
