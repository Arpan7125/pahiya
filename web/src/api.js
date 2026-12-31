// Kept per tab, so a rider and a driver can be open side by side.
const KEY = 'pahiya-session';
export const savedToken = () => sessionStorage.getItem(KEY);
export function saveToken(token) {
  if (token) sessionStorage.setItem(KEY, token);
  else sessionStorage.removeItem(KEY);
}

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function call(path, { token, body, method = body ? 'POST' : 'GET' } = {}) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      body: body && JSON.stringify(body),
      headers: { ...(body && { 'content-type': 'application/json' }), ...(token && { authorization: `Bearer ${token}` }) },
    });
  } catch {
    throw new ApiError(0, 'The server cannot be reached. Check your connection and try again.');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(response.status, data?.error ?? 'Something went wrong. Try again.');
  return data;
}
