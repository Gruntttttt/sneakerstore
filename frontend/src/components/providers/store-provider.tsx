"use client";

import { useEffect } from "react";
import { Toaster } from "sonner";
import { useStore } from "@/store/use-store";

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const refreshAll = useStore((s) => s.refreshAll);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  return (
    <>
      {children}
      <Toaster position="top-right" richColors closeButton />
    </>
  );
}
