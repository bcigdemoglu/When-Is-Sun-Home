"use client"; // Error boundaries must be Client Components

import { useEffect, type JSX } from "react";
import { AppErrorFallback } from "@/components/app/AppErrorFallback";

export default function RouteError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}): JSX.Element {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return <AppErrorFallback error={error} onRetry={retry} />;
}
