"use client";

// Lỗi ở root layout: phải tự render <html>/<body>, không có global CSS → style inline.
export default function GlobalError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return (
    <html lang="vi">
      <body
        style={{
          fontFamily: "system-ui, sans-serif",
          display: "flex",
          minHeight: "100vh",
          alignItems: "center",
          justifyContent: "center",
          margin: 0,
          textAlign: "center",
        }}
      >
        <div style={{ maxWidth: 420, padding: 16 }}>
          <title>Đã có lỗi xảy ra — Roamly</title>
          <h2>Đã có lỗi xảy ra</h2>
          <p style={{ color: "#666" }}>
            Hệ thống gặp sự cố. Vui lòng thử lại sau giây lát.
          </p>
          <button
            onClick={() => retry()}
            style={{
              padding: "8px 16px",
              borderRadius: 8,
              border: "none",
              background: "#f0634c",
              color: "#fff",
              cursor: "pointer",
            }}
          >
            Thử lại
          </button>
          {error.digest && (
            <p style={{ fontSize: 12, color: "#999" }}>Mã lỗi: {error.digest}</p>
          )}
        </div>
      </body>
    </html>
  );
}
