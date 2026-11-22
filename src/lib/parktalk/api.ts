/**
 * ParkTalk Backend API Client
 * Seamlessly connects React Frontend to Node.js/PostgreSQL Backend
 */

const API_BASE = import.meta.env.VITE_API_BASE_URL || "/api";

export function getToken(): string | null {
  try {
    return localStorage.getItem("parktalk_jwt_token");
  } catch {
    return null;
  }
}

export function setToken(token: string | null) {
  try {
    if (token) localStorage.setItem("parktalk_jwt_token", token);
    else localStorage.removeItem("parktalk_jwt_token");
  } catch {}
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

