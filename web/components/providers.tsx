"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            refetchOnWindowFocus: false,
            retry: 1,
            // 功能页之间来回切时别再整张列表重拉：20s 内直接用缓存，
            // 过了 staleTime 下一次挂载才刷新。写操作照旧 invalidate。
            staleTime: 20_000,
            gcTime: 5 * 60_000,
          },
        },
      })
  );
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
