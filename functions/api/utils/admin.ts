import { errorResponse } from './http';

export function authorizeAdminRequest(
  request: Request,
  env: { ADMIN_API_TOKEN?: string }
): Response | null {
  const expectedToken = env.ADMIN_API_TOKEN?.trim();
  if (!expectedToken) {
    return errorResponse(500, 'ADMIN_API_TOKEN 未配置');
  }

  const authorizationHeader = request.headers.get('Authorization')?.trim() || '';
  const fallbackHeader = request.headers.get('X-Admin-Token')?.trim() || '';
  const providedToken = authorizationHeader.startsWith('Bearer ')
    ? authorizationHeader.slice('Bearer '.length).trim()
    : fallbackHeader;

  if (providedToken !== expectedToken) {
    return errorResponse(401, 'Unauthorized');
  }

  return null;
}
