/** Đường dẫn trang đăng nhập kèm `callbackUrl` để quay lại `path` sau khi đăng nhập. */
export function signInUrl(path: string, signInPath = "/sign-in"): string {
  return `${signInPath}?callbackUrl=${encodeURIComponent(path)}`;
}

/** URL `path` có thuộc khu `prefix` không (VD: "/provider" khớp "/provider", "/provider/x", "/provider?y"). */
export function isUnderPath(path: string, prefix: string): boolean {
  return (
    path === prefix ||
    path.startsWith(`${prefix}/`) ||
    path.startsWith(`${prefix}?`) ||
    path.startsWith(`${prefix}#`)
  );
}

export type AuthRole = "customer" | "provider" | "admin";

const AUTH_PATHS = ["/sign-in", "/sign-up", "/admin/sign-in"] as const;

function isAuthPath(path: string): boolean {
  return AUTH_PATHS.some((prefix) => isUnderPath(path, prefix));
}

/**
 * Chỉ nhận đường dẫn nội bộ để tránh open redirect; nếu có `allowedPrefix`
 * thì đường dẫn phải nằm trong khu đó. Trả `null` khi không hợp lệ.
 */
export function safeCallbackUrl(raw: string | null | undefined, allowedPrefix?: string): string | null {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return null;
  if (allowedPrefix && !isUnderPath(raw, allowedPrefix)) return null;
  return raw;
}

/**
 * Xác định URL đích an toàn sau khi đăng nhập/đăng ký theo vai trò,
 * chặn vòng lặp quay lại các trang auth (`/sign-in`, `/sign-up`, `/admin/sign-in`).
 */
export function resolvePostAuthUrl(
  role: AuthRole,
  rawCallbackUrl: string | null | undefined,
  fallback?: string,
): string {
  const safe = safeCallbackUrl(rawCallbackUrl);
  if (role === "admin") {
    const defaultUrl = fallback ?? "/admin";
    return safe && isUnderPath(safe, "/admin") && !isAuthPath(safe) ? safe : defaultUrl;
  }
  if (role === "provider") {
    const defaultUrl = fallback ?? "/provider";
    return safe && isUnderPath(safe, "/provider") && !isAuthPath(safe) ? safe : defaultUrl;
  }
  const defaultUrl = fallback ?? "/";
  if (!safe || isAuthPath(safe) || isUnderPath(safe, "/provider") || isUnderPath(safe, "/admin")) {
    return defaultUrl;
  }
  return safe;
}
