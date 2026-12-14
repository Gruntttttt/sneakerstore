import { cookies, headers as requestHeaders } from "next/headers";
import { isIP } from "node:net";
import type { AuthUser } from "./types";

const BACKEND_INTERNAL_URL =
  process.env.BACKEND_INTERNAL_URL || "http://127.0.0.1:4000";

const DEFAULT_TIMEOUT_MS = Number(process.env.BACKEND_FETCH_TIMEOUT_MS || 4500);

export type BackendResult<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; unavailable: boolean; error: string };

/**
 * Server-side HTTP client from Next.js Server Components -> separated Express Backend.
 * Automatically forwards browser session cookies and handles backend downtime gracefully
 * so shutting down the backend service never crashes the frontend process.
 */
export async function backendFetch<T>(
  path: string,
  options?: { forwardCookies?: boolean; timeoutMs?: number }
): Promise<BackendResult<T>> {
  const headers: Record<string, string> = {
    Accept: "application/json",
  };

  if (process.env.TRUST_SHOP_PROXY === "true") {
    // Nginx overwrites X-Real-IP on every incoming page request.
    const ip = (await requestHeaders()).get("x-real-ip");
    if (ip && isIP(ip)) headers["X-Forwarded-For"] = ip;
  }

  if (options?.forwardCookies !== false) {
    try {
      const cookieStore = await cookies();
      const serialized = cookieStore
        .getAll()
        .map((c) => `${c.name}=${c.value}`)
        .join("; ");
      if (serialized) {
        headers.Cookie = serialized;
      }
    } catch {
      // Static metadata / build-time invocation without request cookie context
    }
  }

  try {
    const res = await fetch(`${BACKEND_INTERNAL_URL}${path}`, {
      method: "GET",
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(options?.timeoutMs ?? DEFAULT_TIMEOUT_MS),
    });

    if (res.status >= 500) {
      let msg = "Dịch vụ Backend API tạm thời không phản hồi.";
      try {
        const body = (await res.json()) as { error?: string };
        if (body?.error) msg = body.error;
      } catch {
        // ignore parse failure
      }
      return { ok: false, status: res.status, unavailable: true, error: msg };
    }

    const body = (await res.json()) as T & { error?: string };
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        unavailable: false,
        error: body?.error || `Backend trả về lỗi ${res.status}`,
      };
    }

    return { ok: true, status: res.status, data: body };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Không thể kết nối tới Backend API";
    return {
      ok: false,
      status: 503,
      unavailable: true,
      error: message,
    };
  }
}

export async function getServerUser(): Promise<{
  user: AuthUser | null;
  backendUnavailable: boolean;
}> {
  const res = await backendFetch<{ user: AuthUser | null }>("/api/auth/me");
  if (!res.ok) {
    return { user: null, backendUnavailable: res.unavailable };
  }
  return { user: res.data.user, backendUnavailable: false };
}
