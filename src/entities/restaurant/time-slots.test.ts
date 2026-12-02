import { describe, expect, test } from "bun:test";
import { FIXED_TIME_SLOTS, slotsForOpeningHours } from "./time-slots";

describe("slotsForOpeningHours", () => {
  test("10:00-14:00 → 8 slot", () => {
    const slots = slotsForOpeningHours("10:00", "14:00");
    expect(slots).toHaveLength(8);
    expect(slots[0]).toEqual({ startTime: "10:00", endTime: "10:30" });
    expect(slots[7]).toEqual({ startTime: "13:30", endTime: "14:00" });
  });

  test("làm tròn vào trong", () => {
    const slots = slotsForOpeningHours("07:15", "09:50");
    expect(slots[0].startTime).toBe("07:30");
    expect(slots[slots.length - 1].endTime).toBe("09:30");
  });

  test("cả ngày → kẹp về khung cố định", () => {
    expect(slotsForOpeningHours("00:00", "23:59")).toEqual(FIXED_TIME_SLOTS);
  });

  test("đóng cửa trước/bằng giờ mở → rỗng", () => {
    expect(slotsForOpeningHours("22:00", "06:00")).toEqual([]);
    expect(slotsForOpeningHours("10:00", "10:00")).toEqual([]);
  });
});
