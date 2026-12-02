import { describe, expect, test } from "bun:test";
import { mergeSuggestion } from "./merge";

const empty = { description: null, tagIds: [], amenities: [] };
const sug = (o: Partial<{ description: string; tagIds: string[]; amenities: string[] }> = {}) => ({
  description: "Mô tả mới",
  tagIds: [],
  amenities: [],
  ...o,
});

describe("mergeSuggestion", () => {
  test("điền mô tả khi đang trống", () => {
    const r = mergeSuggestion({ description: "", tagIds: [], amenities: [] }, sug(), empty);
    expect(r.next.description).toBe("Mô tả mới");
    expect(r.applied.description).toBe(true);
  });

  test("thay mô tả do autofill điền trước đó nếu người dùng chưa sửa", () => {
    const r = mergeSuggestion(
      { description: "Mô tả cũ", tagIds: [], amenities: [] },
      sug(),
      { ...empty, description: "Mô tả cũ" },
    );
    expect(r.next.description).toBe("Mô tả mới");
    expect(r.applied.description).toBe(true);
  });

  test("giữ mô tả người dùng đã sửa", () => {
    const r = mergeSuggestion(
      { description: "Tôi tự viết", tagIds: [], amenities: [] },
      sug(),
      { ...empty, description: "Mô tả cũ" },
    );
    expect(r.next.description).toBe("Tôi tự viết");
    expect(r.applied.description).toBe(false);
  });

  test("gỡ tag tự thêm lần trước, giữ tag của người dùng, thêm tag mới", () => {
    const r = mergeSuggestion(
      { description: "", tagIds: ["u1", "a1", "a2"], amenities: [] },
      sug({ tagIds: ["a2", "n1"] }),
      { ...empty, tagIds: ["a1", "a2"] },
    );
    expect(r.next.tagIds).toEqual(["u1", "a2", "n1"]);
    expect(r.applied.tagIds).toEqual(["a2", "n1"]);
  });

  test("không tính tag người dùng đã có là tag mới", () => {
    const r = mergeSuggestion(
      { description: "", tagIds: ["u1"], amenities: [] },
      sug({ tagIds: ["u1", "n1"] }),
      empty,
    );
    expect(r.next.tagIds).toEqual(["u1", "n1"]);
    expect(r.applied.tagIds).toEqual(["n1"]);
  });

  test("tiện nghi: gỡ cái tự thêm, dedupe không phân biệt hoa thường", () => {
    const r = mergeSuggestion(
      { description: "", tagIds: [], amenities: ["Wi-Fi", "Hồ bơi"] },
      sug({ amenities: ["hồ bơi", "Spa", "SPA"] }),
      { ...empty, amenities: ["Hồ bơi"] },
    );
    expect(r.next.amenities).toEqual(["Wi-Fi", "hồ bơi", "Spa"]);
    expect(r.applied.amenities).toEqual(["hồ bơi", "Spa"]);
  });

  test("gợi ý rỗng: không áp dụng gì", () => {
    const r = mergeSuggestion(
      { description: "Của tôi", tagIds: ["u1"], amenities: ["X"] },
      sug({ description: "" }),
      empty,
    );
    expect(r.applied).toEqual({ description: false, tagIds: [], amenities: [] });
    expect(r.next).toEqual({ description: "Của tôi", tagIds: ["u1"], amenities: ["X"] });
  });
});
