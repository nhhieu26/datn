import { optimizeInputSchema, optimizeTrip } from "@/features/trip-planner/server/optimize";

export const maxDuration = 60;

const forbidden = () => Response.json({ status: "error", message: "Không được phép." }, { status: 403 });

/** Chặn gọi từ trang khác: Origin (nếu có) phải cùng host, Sec-Fetch-Site không được là cross-site. */
function isSameSite(req: Request): boolean {
  if (req.headers.get("sec-fetch-site") === "cross-site") return false;
  const origin = req.headers.get("origin");
  if (!origin) return true;
  try {
    return new URL(origin).host === req.headers.get("host");
  } catch {
    return false;
  }
}

export async function POST(req: Request) {
  if (!isSameSite(req)) return forbidden();
  const body = await req.json().catch(() => null);
  const parsed = optimizeInputSchema.safeParse(body);
  if (!parsed.success) return Response.json({ status: "error", message: "Dữ liệu không hợp lệ" }, { status: 400 });
  try {
    return Response.json(await optimizeTrip(parsed.data));
  } catch (e) {
    console.error("trip-optimize:", e);
    return Response.json({ status: "error", message: "Không tối ưu được lộ trình, hãy thử lại." });
  }
}
