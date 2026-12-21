"use client";

import { RouteError } from "@/shared/components/route-error";

export default function Error(props: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return <RouteError {...props} homeHref="/trip-planner" />;
}
