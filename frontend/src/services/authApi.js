const env = import.meta.env || {};
const apiBase = (
  env.VITE_API_BASE_URL || (env.PROD ? '/api/v1' : 'http://localhost:5000/api/v1')
).replace(/\/+$/, '');

export class ApiError extends Error {
  constructor(message, status = 0, code = 'NETWORK_ERROR') {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

export async function apiRequest(path, { method = 'GET', body, token, timeoutMs = 15000 } = {}) {
  if (
    typeof path !== 'string' ||
    !path.startsWith('/') ||
    path.startsWith('//') ||
    path.includes('\\')
  ) {
    throw new ApiError('Invalid API path.', 0, 'INVALID_PATH');
  }
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = 'Bearer ' + token;

  let response;
  try {
    response = await fetch(apiBase + path, {
      method,
      headers,
      credentials: 'include',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch (error) {
    if (error.name === 'TimeoutError')
      throw new ApiError('The request timed out. Refresh before trying again.', 0, 'TIMEOUT');
    throw new ApiError('Cannot reach FleetMind AI. Check your connection and the API address.');
  }

  const result = await response.json().catch(() => null);
  if (!response.ok || result?.success !== true) {
    throw new ApiError(
      typeof result?.message === 'string'
        ? result.message
        : 'Unexpected response from the FleetMind API.',
      response.status,
      typeof result?.code === 'string' ? result.code : 'API_ERROR',
    );
  }
  return result.data;
}
