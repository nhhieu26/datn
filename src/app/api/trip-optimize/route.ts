import { optimizeInputSchema, optimizeTrip } from "@/features/trip-planner/server/optimize";

export const maxDuration = 60;

export async function POST(req: Request) {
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
