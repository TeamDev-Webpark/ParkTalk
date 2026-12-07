/**
 * ParkTalk Backend API Client
 * Seamlessly connects React Frontend to Node.js/PostgreSQL Backend
 */

const API_BASE = import.meta.env.VITE_API_BASE_URL || "/api";
export const TOKEN_KEY = "parktalk_jwt_token";

export function getSessionToken(): string | null {
  try {
    return sessionStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function getToken(): string | null {
  const sessionToken = getSessionToken();
  if (sessionToken) return sessionToken;
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setToken(token: string | null, remember = false) {
  try {
    if (token && remember) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {}
  try {
    if (token && !remember) sessionStorage.setItem(TOKEN_KEY, token);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {}
}

/** Swaps in a reissued token, keeping it in whichever storage holds the current one. */
export function replaceToken(token: string) {
  setToken(token, !getSessionToken() && Boolean(getToken()));
}

export async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const res = await apiResponse(path, options);
  return res.json();
}

export async function requestFile(path: string) {
  return (await apiResponse(path)).blob();
}

async function apiResponse(path: string, options: RequestInit = {}) {
  const token = getToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(options.headers as Record<string, string> || {}),
  };

  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({}));
    if (res.status === 401 && token && getToken() === token) setToken(null);
    throw new Error(errorBody.error || `Request failed with status ${res.status}`);
  }

  return res;
}

// Health check to test if backend is online
export async function checkBackendHealth(): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE}/health`, { method: "GET" });
    return res.ok && (await res.json()).status === "ok";
  } catch {
    return false;
  }
}

// Auth
export async function apiLogin(email: string, password: string) {
  const data = await request<{ token: string; user: unknown }>("/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  return data;
}

