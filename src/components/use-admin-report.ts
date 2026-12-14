"use client";

import { useEffect, useState } from "react";

// Only display data for the current filters, including during the debounce
// interval and while refreshing after a staff action.
export function useAdminReport<T>(url: string, delay: number, fallback: string) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ url: string; revision: number; data?: T; error?: string }>();

  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(url, { cache: "no-store", signal });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || fallback);
        if (!signal.aborted) setResult({ url, revision, data });
      } catch (error) {
        if (!signal.aborted) setResult({ url, revision, error: error instanceof Error ? error.message : fallback });
      }
    }, delay);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [url, revision, delay, fallback]);

  const current = result?.url === url && result.revision === revision ? result : undefined;
  return {
    data: current?.data,
    error: current?.error,
    loading: Boolean(url && !current),
    refresh: () => setRevision(value => value + 1),
  };
}
