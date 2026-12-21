"use client";

import { useEffect } from "react";
import Link from "next/link";
import { Button, buttonVariants } from "@/components/ui/button";

/** Giao diện lỗi dùng chung cho các error.tsx: báo lỗi thân thiện, cho thử lại không mất trang. */
export function RouteError({
  error,
  retry,
  homeHref = "/",
}: {
  error: Error & { digest?: string };
  retry: () => void;
  homeHref?: string;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="mx-auto flex min-h-[50vh] max-w-md flex-col items-center justify-center gap-4 px-4 py-16 text-center">
      <h2 className="text-xl font-semibold">Đã có lỗi xảy ra</h2>
      <p className="text-sm text-muted-foreground">
        Hệ thống gặp sự cố khi tải trang này. Vui lòng thử lại sau giây lát.
      </p>
      <div className="flex gap-2">
        <Button onClick={() => retry()}>Thử lại</Button>
        <Link href={homeHref} className={buttonVariants({ variant: "outline" })}>
          Về trang chính
        </Link>
      </div>
      {error.digest && (
        <p className="text-xs text-muted-foreground">Mã lỗi: {error.digest}</p>
      )}
    </div>
  );
}
