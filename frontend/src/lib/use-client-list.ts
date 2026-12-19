"use client";

import { useEffect, useState } from "react";
import { requestJson, requestMessage } from "./client-request";

export function useClientList<T>(url: string, field: string) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{ key: string; items?: T[]; error?: string }>();
  const key = JSON.stringify([url, field, revision]);
  useEffect(() => {
    const controller = new AbortController();
    if (url) {
      requestJson<Record<string, T[]>>(url, { cache: "no-store", signal: controller.signal })
        .then((data) => {
          if (!Array.isArray(data[field])) throw new Error("Invalid list");
          if (!controller.signal.aborted) setResult({ key, items: data[field] });
        })
        .catch((error) => {
          if (!controller.signal.aborted) setResult({ key, error: requestMessage(error) });
        });
    }
    return () => controller.abort();
  }, [url, field, key]);
  const current = result?.key === key ? result : undefined;
  return { items: current?.items ?? [], error: current?.error, loading: Boolean(url) && !current, reload: () => setRevision((n) => n + 1) };
}
