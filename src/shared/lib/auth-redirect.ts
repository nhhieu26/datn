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

/**
 * Chỉ nhận đường dẫn nội bộ để tránh open redirect; nếu có `allowedPrefix`
 * thì đường dẫn phải nằm trong khu đó. Trả `null` khi không hợp lệ.
 */
export function safeCallbackUrl(raw: string | null | undefined, allowedPrefix?: string): string | null {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return null;
  if (allowedPrefix && !isUnderPath(raw, allowedPrefix)) return null;
  return raw;
}
