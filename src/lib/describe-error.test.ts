import { describe, expect, test } from "bun:test";
import { describeError } from "./describe-error";

describe("describeError", () => {
  test("lỗi gọi API: lấy tên, status, retryable, body (cắt 1000 ký tự)", () => {
    const e = Object.assign(new Error("Bad Request"), {
      name: "AI_APICallError",
      statusCode: 400,
      isRetryable: false,
      url: "https://x/v1/models/m:streamGenerateContent",
      responseBody: "x".repeat(1500),
    });
    const d = describeError(e);
    expect(d).toMatchObject({ name: "AI_APICallError", message: "Bad Request", statusCode: 400, isRetryable: false, url: "https://x/v1/models/m:streamGenerateContent" });
    expect(d.responseBody?.length).toBe(1000);
  });

  test("RetryError: mô tả lastError và cause lồng nhau", () => {
    const last = Object.assign(new Error("quota"), { name: "AI_APICallError", statusCode: 429 });
    const e = Object.assign(new Error("Failed after 3 attempts"), { name: "AI_RetryError", lastError: last, cause: new TypeError("fetch failed") });
    const d = describeError(e);
    expect(d.lastError).toMatchObject({ name: "AI_APICallError", statusCode: 429, message: "quota" });
    expect(d.cause).toMatchObject({ name: "TypeError", message: "fetch failed" });
  });

  test("giá trị không phải Error", () => {
    expect(describeError("boom")).toEqual({ name: "unknown", message: "boom" });
    expect(describeError({ code: 1 })).toEqual({ name: "unknown", message: '{"code":1}' });
  });
});
