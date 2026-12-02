// Rút các trường hữu ích từ lỗi của AI SDK / provider (APICallError, RetryError, StreamProviderError...)
// để log và gửi lên Langfuse — `String(error)` thường chỉ còn "An error occurred".
export type ErrorInfo = {
  name: string;
  message: string;
  statusCode?: number;
  isRetryable?: boolean;
  url?: string;
  responseBody?: string;
  lastError?: ErrorInfo;
  cause?: ErrorInfo;
};

const BODY_MAX = 1000;

export function describeError(error: unknown, depth = 0): ErrorInfo {
  if (!(error instanceof Error)) {
    return { name: "unknown", message: typeof error === "string" ? error : JSON.stringify(error) };
  }
  const e = error as Error & Partial<Record<"statusCode" | "isRetryable" | "url" | "responseBody" | "lastError", unknown>>;
  const info: ErrorInfo = { name: e.name, message: e.message };
  if (typeof e.statusCode === "number") info.statusCode = e.statusCode;
  if (typeof e.isRetryable === "boolean") info.isRetryable = e.isRetryable;
  if (typeof e.url === "string") info.url = e.url;
  if (typeof e.responseBody === "string") info.responseBody = e.responseBody.slice(0, BODY_MAX);
  // Giới hạn độ sâu phòng chuỗi cause vòng lặp
  if (depth < 3) {
    if (e.lastError != null) info.lastError = describeError(e.lastError, depth + 1);
    if (e.cause != null) info.cause = describeError(e.cause, depth + 1);
  }
  return info;
}
