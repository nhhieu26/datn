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
 * Dòng thông báo ở đầu form, mở popup bản đồ Google để chọn địa điểm → trả dữ liệu cho form tự điền,
 * rồi tải tối đa `maxPhotos` ảnh (qua proxy) và trả về dạng File.
 */
export function GooglePlaceAutofill({
  kind,
  onPick,
  onPhotos,
  maxPhotos = 5,
  status,
  onPickStart,
}: {
  kind: PlaceAutofillKind;
  /**
   * Trả về chuỗi cảnh báo (VD: không xác định được tỉnh) để hiển thị, nếu có.
   * Có thể trả Promise (VD: chờ AI soạn mô tả) — popup chỉ đóng khi Promise xong.
   */
  onPick: (data: PlaceAutofill) => string | void | Promise<string | void>;
  onPhotos?: (files: File[]) => void;
  /** Số ảnh còn có thể thêm vào form */
  maxPhotos?: number;
  /** Dòng trạng thái do form truyền vào (VD: AI đang soạn mô tả) */
  status?: ReactNode;
  /** Gọi ngay khi người dùng xác nhận một địa điểm, trước khi tải chi tiết (để hủy kết quả cũ) */
  onPickStart?: () => void;
}) {
  const pickReqRef = useRef(0);

  const [dialogOpen, setDialogOpen] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [stage, setStage] = useState<"details" | "filling">("details");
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
    onPickStart?.();
    // Giữ popup mở tới khi điền xong (chi tiết + ảnh + AI)
    setFetching(true);
    setStage("details");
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
      setStage("filling");
      const [pickWarning] = await Promise.all([
        Promise.resolve(onPick(data)).catch(() => undefined),
        importPhotos(data, reqId).catch(() => undefined),
      ]);
      if (reqId !== pickReqRef.current) return;
      setWarning(pickWarning || null);
      setDialogOpen(false);
    } catch {
      // Không đóng popup: báo lỗi ngay trong popup để người dùng chọn lại
      if (reqId === pickReqRef.current) setPickError("Không lấy được thông tin địa điểm. Thử lại sau.");
    } finally {
      if (reqId === pickReqRef.current) setFetching(false);
    }
  };

  // Dòng tiến trình hiển thị trong popup khi đang điền
  const progress: ReactNode = !fetching ? null : stage === "details" ? (
    "Đang lấy thông tin địa điểm…"
  ) : (
    <>
      Đã điền thông tin cơ bản
      {photoStatus.state === "loading" ? " · Đang nhập ảnh…" : null}
      {status ? <> · {status}</> : null}
    </>
  );

  const linkButton =
    "font-medium underline underline-offset-2 hover:no-underline focus:outline-hidden disabled:opacity-60";
  const attribution = picked
    ? [...new Set(picked.photos.map((p) => p.attribution).filter(Boolean))].join(", ")
    : "";

  return (
    <>
      {picked ? (
        <div
          className="rounded-lg border border-teal-200 bg-teal-50 p-3 text-sm text-teal-800"
          role="status"
        >
          <div className="flex items-start gap-x-2">
            <PinIcon className="mt-0.5 size-4 shrink-0" />
            <p className="min-w-0 flex-1">
              <span className="font-medium">Đã điền từ Google Maps: {picked.name}</span>
              {picked.rating != null ? <span> ★{picked.rating.toFixed(1)}</span> : null}
              {fetching && stage === "details" ? <span> · Đang lấy thông tin…</span> : null}
              {photoStatus.state === "loading" ? <span> · Đang nhập ảnh…</span> : null}
              {photoStatus.state === "done" ? (
                <span>
                  {" "}
                  · Đã thêm {photoStatus.count} ảnh
                  {photoStatus.failed > 0 ? ` (${photoStatus.failed} không tải được)` : ""}
                </span>
              ) : null}
              {status ? <> · {status}</> : null}
              {warning ? <span className="text-amber-700"> · {warning}</span> : null}
              {" · "}
              {picked.googleMapsUrl ? (
                <>
                  <a className={linkButton} href={picked.googleMapsUrl} rel="noreferrer" target="_blank">
                    Xem trên Google Maps
                  </a>
                  {" · "}
                </>
              ) : null}
              <button className={linkButton} disabled={fetching} onClick={() => setDialogOpen(true)} type="button">
                Chọn lại
              </button>
              {attribution ? (
                <span className="block text-xs text-teal-700">Ảnh: {attribution} / Google Maps.</span>
              ) : null}
            </p>
          </div>
        </div>
      ) : (
        <div className="rounded-lg border border-primary-line bg-primary-50 p-3 text-sm text-primary-800">
          <div className="flex items-start gap-x-2">
            <PinIcon className="mt-0.5 size-4 shrink-0" />
            <p className="min-w-0 flex-1">
              Có sẵn trên Google Maps? Tìm để tự điền nhanh thông tin, ảnh và mô tả.{" "}
              <button className={linkButton} disabled={fetching} onClick={() => setDialogOpen(true)} type="button">
                Tìm trên Google Maps
              </button>
              {fetching ? (
                <span className="ms-2 inline-block size-3.5 animate-spin rounded-full border-2 border-primary border-t-transparent align-middle" />
              ) : null}
              {pickError ? <span className="text-red-600"> {pickError}</span> : null}
            </p>
          </div>
        </div>
      )}
      {picked && pickError ? (
        <p className="-mt-2 text-xs text-red-600">{pickError}</p>
      ) : null}

      <GooglePlacePickerDialog
        busy={fetching}
        error={pickError}
        kind={kind}
        onClose={() => setDialogOpen(false)}
        onConfirm={(id) => void selectPlace(id)}
        open={dialogOpen}
        progress={progress}
      />
    </>
  );
}
