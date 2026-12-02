"use client";

import { CalendarDaysIcon, PlusIcon, TrashIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { PageBanner } from "@/features/customer/components/page-banner";
import { createTrip, deleteTrip } from "../lib/storage";
import { useTrips } from "../lib/use-trips";

export function TripList() {
  const router = useRouter();
  const stored = useTrips();
  // Xóa hai bước: bấm "Xóa" rồi xác nhận
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const trips = useMemo(
    () => (stored === undefined ? undefined : Object.values(stored).sort((a, b) => b.createdAt - a.createdAt)),
    [stored],
  );

  function start() {
    const trip = createTrip();
    router.push(`/trip-planner/${trip.id}`);
  }

  return (
    <div className="font-[family-name:var(--font-dm-sans)] text-new-paragraph">
      <PageBanner items={[{ label: "Trang chủ", href: "/" }, { label: "Lộ trình" }]} title="Lộ trình của tôi" />

      <section className="page-x flex flex-col gap-6 py-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-new-title">Lộ trình đã lưu trên trình duyệt này</h2>
          <button
            className="flex items-center gap-1.5 rounded bg-new-teal-cta px-4 py-2.5 text-sm font-semibold text-white hover:bg-new-teal-hover"
            onClick={start}
            type="button"
          >
            <PlusIcon className="size-4" /> Tạo lộ trình mới
          </button>
        </div>

        {trips === undefined ? (
          <div className="h-32 animate-pulse rounded-md bg-new-section-bg" />
        ) : trips.length === 0 ? (
          <p className="rounded-md bg-new-section-bg p-6 text-sm">Bạn chưa có lộ trình nào.</p>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {trips.map((trip) => {
              const days = trip.itinerary?.days.length ?? 0;
              return (
                <li className="rounded-md bg-new-section-bg p-5" key={trip.id}>
                  <Link className="group block" href={`/trip-planner/${trip.id}`}>
                    <p className="truncate font-semibold text-new-title group-hover:text-new-teal-cta">{trip.title}</p>
                    <p className="mt-2 flex items-center gap-1 text-xs font-medium">
                      <CalendarDaysIcon className="size-3.5 text-new-teal-cta" />
                      {days > 0 ? `${days} ngày` : "Chưa có lịch trình"}
                    </p>
                    <p className="mt-1 text-xs">
                      Tạo lúc {new Date(trip.createdAt).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" })}
                    </p>
                  </Link>
                  <div className="mt-3 flex items-center justify-end gap-3 text-xs font-semibold">
                    {confirmId === trip.id ? (
                      <>
                        <span>Xóa lộ trình này?</span>
                        <button
                          className="text-red-600 hover:underline"
                          onClick={() => {
                            deleteTrip(trip.id);
                            setConfirmId(null);
                          }}
                          type="button"
                        >
                          Xác nhận xóa
                        </button>
                        <button className="hover:underline" onClick={() => setConfirmId(null)} type="button">
                          Hủy
                        </button>
                      </>
                    ) : (
                      <button
                        aria-label={`Xóa lộ trình ${trip.title}`}
                        className="flex items-center gap-1 text-new-placeholder hover:text-red-500"
                        onClick={() => setConfirmId(trip.id)}
                        type="button"
                      >
                        <TrashIcon className="size-3.5" /> Xóa
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
