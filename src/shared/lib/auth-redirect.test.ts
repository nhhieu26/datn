import { describe, expect, test } from "bun:test";
import { isUnderPath, resolvePostAuthUrl, safeCallbackUrl, signInUrl } from "./auth-redirect";

describe("signInUrl", () => {
  test("mã hóa đường dẫn kèm query", () => {
    expect(signInUrl("/booking/tour/abc?date=2026-12-24&guests=2")).toBe(
      "/sign-in?callbackUrl=%2Fbooking%2Ftour%2Fabc%3Fdate%3D2026-12-24%26guests%3D2",
    );
  });
  test("trang đăng nhập tùy chỉnh", () => {
    expect(signInUrl("/admin/users", "/admin/sign-in")).toBe("/admin/sign-in?callbackUrl=%2Fadmin%2Fusers");
  });
});

describe("safeCallbackUrl", () => {
  test("nhận đường dẫn nội bộ", () => {
    expect(safeCallbackUrl("/tours/x?a=1")).toBe("/tours/x?a=1");
  });
  test("từ chối URL ngoài / protocol-relative", () => {
    expect(safeCallbackUrl("//evil.com")).toBeNull();
    expect(safeCallbackUrl("/\\evil.com")).toBeNull();
    expect(safeCallbackUrl("https://evil.com")).toBeNull();
    expect(safeCallbackUrl("javascript:alert(1)")).toBeNull();
    expect(safeCallbackUrl(null)).toBeNull();
    expect(safeCallbackUrl("")).toBeNull();
  });
  test("lọc theo prefix", () => {
    expect(safeCallbackUrl("/provider/hotels/create", "/provider")).toBe("/provider/hotels/create");
    expect(safeCallbackUrl("/provider", "/provider")).toBe("/provider");
    expect(safeCallbackUrl("/providerX", "/provider")).toBeNull();
    expect(safeCallbackUrl("/tours/x", "/provider")).toBeNull();
  });
});

describe("isUnderPath", () => {
  test("khớp đúng ranh giới đoạn", () => {
    expect(isUnderPath("/admin?x=1", "/admin")).toBe(true);
    expect(isUnderPath("/administrator", "/admin")).toBe(false);
  });
});

describe("resolvePostAuthUrl", () => {
  test("khách hàng quay lại trang nội bộ kèm query/hash", () => {
    expect(
      resolvePostAuthUrl("customer", "/booking/tour/ha-long?departureId=1&guests=2"),
    ).toBe("/booking/tour/ha-long?departureId=1&guests=2");
    expect(resolvePostAuthUrl("customer", "/articles/kinh-nghiem#comments")).toBe(
      "/articles/kinh-nghiem#comments",
    );
  });

  test("khách hàng không bị chuyển vào khu provider/admin/auth hoặc URL ngoài", () => {
    expect(resolvePostAuthUrl("customer", "/provider/tours")).toBe("/");
    expect(resolvePostAuthUrl("customer", "/admin/users")).toBe("/");
    expect(resolvePostAuthUrl("customer", "/sign-in?callbackUrl=%2F")).toBe("/");
    expect(resolvePostAuthUrl("customer", "/sign-up")).toBe("/");
    expect(resolvePostAuthUrl("customer", "https://evil.com")).toBe("/");
    expect(resolvePostAuthUrl("customer", null, "/dashboard")).toBe("/dashboard");
  });

  test("nhà cung cấp chỉ quay lại đường dẫn thuộc /provider", () => {
    expect(resolvePostAuthUrl("provider", "/provider/hotels/create?step=2")).toBe(
      "/provider/hotels/create?step=2",
    );
    expect(resolvePostAuthUrl("provider", "/booking/tour/abc")).toBe("/provider");
    expect(resolvePostAuthUrl("provider", "/sign-in")).toBe("/provider");
  });

  test("quản trị viên chỉ quay lại đường dẫn thuộc /admin trừ /admin/sign-in", () => {
    expect(resolvePostAuthUrl("admin", "/admin/users?status=active")).toBe(
      "/admin/users?status=active",
    );
    expect(resolvePostAuthUrl("admin", "/admin/sign-in")).toBe("/admin");
    expect(resolvePostAuthUrl("admin", "/admin/sign-in?callbackUrl=%2Fadmin")).toBe("/admin");
    expect(resolvePostAuthUrl("admin", "/tours/abc")).toBe("/admin");
  });
});
