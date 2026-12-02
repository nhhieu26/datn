import { describe, expect, test } from "bun:test";
import { buildDirectionsUrl } from "./google-maps-url";

const s = (i: number, address: string | null = `Đường ${i}`) => ({ name: `Điểm ${i}`, address, placeId: `id${i}` });
const params = (url: string) => new URL(url).searchParams;

describe("buildDirectionsUrl", () => {
  test("2+ điểm → /maps/dir với origin, destination, waypoints và place id", () => {
    const url = buildDirectionsUrl([s(1), s(2), s(3)], "Huế");
    expect(url.startsWith("https://www.google.com/maps/dir/?")).toBe(true);
    const p = params(url);
    expect(p.get("api")).toBe("1");
    expect(p.get("origin")).toBe("Điểm 1, Đường 1");
    expect(p.get("origin_place_id")).toBe("id1");
    expect(p.get("destination")).toBe("Điểm 3, Đường 3");
    expect(p.get("destination_place_id")).toBe("id3");
    expect(p.get("waypoints")).toBe("Điểm 2, Đường 2");
    expect(p.get("waypoint_place_ids")).toBe("id2");
    expect(p.get("travelmode")).toBe("driving");
  });

  test("địa chỉ đã bắt đầu bằng tên thì không lặp tên; không có địa chỉ thì dùng tên", () => {
    const p = params(buildDirectionsUrl([{ name: "Hang Múa", address: "Hang Múa, Ninh Bình", placeId: "a" }, s(2, null)], "X"));
    expect(p.get("origin")).toBe("Hang Múa, Ninh Bình");
    expect(p.get("destination")).toBe("Điểm 2");
    expect(p.has("waypoints")).toBe(false);
  });

  test("quá 11 điểm → giữ đầu, cuối, tối đa 9 waypoint lấy đều", () => {
    const p = params(buildDirectionsUrl(Array.from({ length: 20 }, (_, i) => s(i + 1)), "X"));
    expect(p.get("origin_place_id")).toBe("id1");
    expect(p.get("destination_place_id")).toBe("id20");
    expect(p.get("waypoint_place_ids")!.split("|").length).toBe(9);
  });

  test("1 điểm → /maps/search theo place id; 0 điểm → tìm theo tỉnh", () => {
    const one = buildDirectionsUrl([s(1)], "Huế");
    expect(one.startsWith("https://www.google.com/maps/search/?")).toBe(true);
    expect(params(one).get("query_place_id")).toBe("id1");
    expect(params(buildDirectionsUrl([], "Huế")).get("query")).toBe("Huế, Việt Nam");
  });

  test("link dài quá 2048 ký tự → bỏ địa chỉ (giữ tên + place id), vẫn dài thì giảm waypoint", () => {
    const long = (i: number) => ({ name: `Nhà hàng đặc sản Việt Nam số ${i}`, address: `Số ${i} Đường Trần Hưng Đạo, Phường Xuân Hương, Thành phố Đà Lạt, Lâm Đồng, Việt Nam`, placeId: `ChIJ${"x".repeat(23)}${i}` });
    const url = buildDirectionsUrl(Array.from({ length: 9 }, (_, i) => long(i)), "X");
    expect(url.length).toBeLessThanOrEqual(2048);
    const p = params(url);
    expect(p.get("origin")).toBe("Nhà hàng đặc sản Việt Nam số 0");
    expect(p.get("waypoint_place_ids")!.split("|").length).toBe(7);

    const many = buildDirectionsUrl(Array.from({ length: 11 }, (_, i) => ({ ...long(i), name: `${long(i).name} ${"rất dài ".repeat(6)}` })), "X");
    expect(many.length).toBeLessThanOrEqual(2048);
    expect(params(many).get("destination_place_id")).toBe(long(10).placeId);
  });
});
