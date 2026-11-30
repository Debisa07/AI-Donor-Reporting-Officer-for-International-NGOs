const configuredApiUrl = process.env.NEXT_PUBLIC_API_URL?.trim();

if (process.env.NODE_ENV === "production" && !configuredApiUrl) {
  throw new Error("NEXT_PUBLIC_API_URL must be set to the deployed API URL before building the frontend.");
}

export const API_URL = (configuredApiUrl || "http://localhost:4000/api").replace(/\/+$/, "");
const DEMO_ACCESS_KEY = "reportpilot-demo-access";

export class ApiError extends Error {
  status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    const token = typeof window === "undefined" ? null : window.sessionStorage.getItem(DEMO_ACCESS_KEY);
    response = await fetch(`${API_URL}${path}`, {
      ...init,
      headers: {
        ...(init?.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
        ...init?.headers,
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      cache: "no-store"
    });
  } catch {
    throw new ApiError("Cannot reach the ReportPilot API. Start the server and MongoDB, then try again.", 0);
  }
  const contentType = response.headers.get("content-type") || "";
  if (!response.ok) {
    const body = contentType.includes("application/json") ? await response.json() : null;
    throw new ApiError(body?.error || `The API request failed (${response.status}).`, response.status);
  }
  if (!contentType.includes("application/json")) return response as T;
  return response.json() as Promise<T>;
}

export function hasDemoAccess() {
  return typeof window !== "undefined" && Boolean(window.sessionStorage.getItem(DEMO_ACCESS_KEY));
}

export function clearDemoAccess() {
  if (typeof window !== "undefined") window.sessionStorage.removeItem(DEMO_ACCESS_KEY);
}

export async function loginToDemo(password: string) {
  let response: Response;
  try {
    response = await fetch(`${API_URL}/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
      cache: "no-store"
    });
  } catch {
    throw new ApiError("Cannot reach the ReportPilot API. Try again when the server is available.", 0);
  }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(body?.error || `The API request failed (${response.status}).`, response.status);
  window.sessionStorage.setItem(DEMO_ACCESS_KEY, password);
}
