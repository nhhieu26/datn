"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/** Trang chủ dùng header phẳng (index-two); các trang trong dùng header 2 hàng như template */
export function HeaderSwitch({
  home,
  inner,
}: {
  home: ReactNode;
  inner: ReactNode;
}) {
  return usePathname() === "/" ? home : inner;
}
