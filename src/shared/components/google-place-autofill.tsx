"use client";

import { useRef, useState, type ReactNode } from "react";
import { loadGoogleMaps } from "@/lib/google-maps-loader";
import {
  placeAutofillFields,
  toPlaceAutofill,
  type PlaceAutofill,
  type PlaceAutofillKind,
} from "@/shared/lib/google-place-autofill";
import { GooglePlacePickerDialog } from "./google-place-picker-dialog";

export type { PlaceAutofillKind };

const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const ACCEPTED_PHOTO_TYPES = ["image/jpeg", "image/png"];

type PhotoStatus =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "done"; count: number; failed: number };

async function downloadPhoto(uri: string, name: string): Promise<File> {
  const res = await fetch(`/api/google-places/photo?url=${encodeURIComponent(uri)}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const blob = await res.blob();
  if (!ACCEPTED_PHOTO_TYPES.includes(blob.type) || blob.size > MAX_PHOTO_BYTES) {
    throw new Error("Ảnh không hợp lệ");
  }
  const ext = blob.type === "image/png" ? "png" : "jpg";
  return new File([blob], `${name}.${ext}`, { type: blob.type });
}

const PinIcon = ({ className = "size-4" }: { className?: string }) => (
  <svg
    aria-hidden
    className={className}
    fill="none"
    stroke="currentColor"
    strokeLinecap="round"
    strokeLinejoin="round"
    strokeWidth="2"
    viewBox="0 0 24 24"
  >
    <path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0" />
    <circle cx="12" cy="10" r="3" />
  </svg>
);

/**
 * Nút mở popup bản đồ Google để chọn địa điểm → trả dữ liệu cho form tự điền,
 * rồi tải tối đa `maxPhotos` ảnh (qua proxy) và trả về dạng File.
 */
export function GooglePlaceAutofill({
  kind,
  onPick,
  onPhotos,
  maxPhotos = 5,
  status,
}: {
  kind: PlaceAutofillKind;
  /** Trả về chuỗi cảnh báo (VD: không xác định được tỉnh) để hiển thị, nếu có */
  onPick: (data: PlaceAutofill) => string | void;
  onPhotos?: (files: File[]) => void;
  /** Số ảnh còn có thể thêm vào form */
  maxPhotos?: number;
  /** Dòng trạng thái do form truyền vào (VD: AI đang soạn mô tả) */
  status?: ReactNode;
}) {
  const pickReqRef = useRef(0);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [picked, setPicked] = useState<PlaceAutofill | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [pickError, setPickError] = useState<string | null>(null);
  const [photoStatus, setPhotoStatus] = useState<PhotoStatus>({ state: "idle" });

  const importPhotos = async (data: PlaceAutofill, reqId: number) => {
    const photos = data.photos.slice(0, Math.max(0, maxPhotos));
    if (!onPhotos || photos.length === 0) {
      setPhotoStatus({ state: "idle" });
      return;
    }
    setPhotoStatus({ state: "loading" });
    const results = await Promise.allSettled(
      photos.map((p, i) => downloadPhoto(p.uri, `google-${data.placeId.slice(0, 12)}-${i + 1}`)),
    );
    // Người dùng đã chọn địa điểm khác trong lúc tải
    if (reqId !== pickReqRef.current) return;
    const files = results.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
    if (files.length > 0) onPhotos(files);
    setPhotoStatus({ state: "done", count: files.length, failed: photos.length - files.length });
  };

  const selectPlace = async (placeId: string) => {
    const reqId = ++pickReqRef.current;
    setDialogOpen(false);
    setFetching(true);
    setPickError(null);
    setWarning(null);
    setPhotoStatus({ state: "idle" });

    try {
      const maps = await loadGoogleMaps();
      const lib = (await maps.importLibrary("places")) as google.maps.PlacesLibrary;
      const place = new lib.Place({ id: placeId });
      await place.fetchFields({ fields: placeAutofillFields(kind) });
      if (reqId !== pickReqRef.current) return;
      const data = toPlaceAutofill(place);
      if (!data) throw new Error("Thiếu dữ liệu địa điểm");
      setPicked(data);
      setWarning(onPick(data) || null);
      void importPhotos(data, reqId);
    } catch {
      if (reqId === pickReqRef.current) setPickError("Không lấy được thông tin địa điểm. Thử lại sau.");
    } finally {
      if (reqId === pickReqRef.current) setFetching(false);
    }
  };

  return (
    <div className="rounded-lg border border-dashed border-primary-line bg-primary-50/40 p-3 md:p-4">
      <button
        className="inline-flex items-center gap-x-1.5 rounded-lg border border-dashed border-primary-line bg-layer px-3 py-2 text-sm font-medium text-primary hover:bg-layer-hover focus:outline-hidden disabled:opacity-60"
        disabled={fetching}
        onClick={() => setDialogOpen(true)}
        type="button"
      >
        <PinIcon className="size-4" />
        Tìm trên Google Maps để tự điền
        {fetching ? (
          <span className="ms-1 size-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        ) : null}
      </button>
      <p className="mt-2 text-xs text-muted-foreground-1">
        Chọn một địa điểm trên bản đồ để tự điền tên, địa chỉ, tỉnh/thành, vị trí
        {kind === "restaurant" ? ", số điện thoại" : ""}
        {kind === "destination" ? ", giờ mở cửa" : ""} và ảnh. Bạn vẫn có thể sửa lại.
      </p>

      <GooglePlacePickerDialog
        kind={kind}
        onClose={() => setDialogOpen(false)}
        onConfirm={(id) => void selectPlace(id)}
        open={dialogOpen}
      />

      {pickError ? <p className="mt-2 text-xs text-red-600">{pickError}</p> : null}

      {picked ? (
        <div className="mt-3 space-y-1 rounded-lg border border-layer-line bg-layer px-3 py-2 text-xs text-muted-foreground-1">
          <p className="text-sm font-medium text-foreground">
            Đã điền từ Google Maps: {picked.name}
            {picked.rating != null ? (
              <span className="ms-1.5 font-normal text-muted-foreground-1">
                ★ {picked.rating.toFixed(1)}
                {picked.userRatingCount != null ? ` (${picked.userRatingCount.toLocaleString("vi-VN")})` : ""}
              </span>
            ) : null}
          </p>
          <p>Kiểm tra lại các trường trước khi lưu.</p>
          {warning ? <p className="text-amber-600">{warning}</p> : null}
          {status}
          {photoStatus.state === "loading" ? <p>Đang nhập ảnh từ Google Maps…</p> : null}
          {photoStatus.state === "done" ? (
            <p>
              Đã thêm {photoStatus.count} ảnh
              {photoStatus.failed > 0 ? ` (${photoStatus.failed} ảnh không tải được)` : ""}.
              {picked.photos.some((p) => p.attribution)
                ? ` Ảnh: ${[...new Set(picked.photos.map((p) => p.attribution).filter(Boolean))].join(", ")} / Google Maps.`
                : ""}
            </p>
          ) : null}
          {picked.googleMapsUrl ? (
            <a
              className="inline-block font-medium text-primary hover:underline"
              href={picked.googleMapsUrl}
              rel="noreferrer"
              target="_blank"
            >
              Xem trên Google Maps
            </a>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
