import { describe, expect, test } from "bun:test";
import { createLatestGuard } from "./latest-guard";

describe("createLatestGuard", () => {
  test("ignores stale result", () => {
    const guard = createLatestGuard();
    const a = guard.next();
    const b = guard.next();
    expect(guard.isLatest(a)).toBe(false);
    expect(guard.isLatest(b)).toBe(true);
  });
});
