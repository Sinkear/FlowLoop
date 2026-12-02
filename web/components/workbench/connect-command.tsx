"use client";

// 一行接入命令。脚本由 daemon 现生成（GET /bootstrap.sh）：它会把同目录的
// flowloop CLI 下到 ~/.flowloop/bin，然后后台常驻 connect —— 新机器不再需要
// 「先装 CLI、再记地址、再手动跑起来」这三步。Web 侧只需给出这条 curl。

import { useEffect, useState } from "react";
import { Check, Copy, Terminal } from "lucide-react";
import { cn } from "@/lib/utils";

export function bootstrapCommand(): string {
  // 走同源 /backend（dev 由 Next 反代到 47813，生产由 daemon 直接服务），
  // 所以不需要在前端写死 daemon 端口。仅在浏览器里调用：SSR 阶段拿不到
  // 真实 origin，写死一个 loopback 会造成 hydration 前后文本不一致。
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  return `curl -fsSL ${origin}/backend/bootstrap.sh | sh`;
}

export function ConnectCommand({ className }: { className?: string }) {
  const [copied, setCopied] = useState(false);
  const [cmd, setCmd] = useState("");
  // 客户端挂载后再算命令：服务端渲染不知道站点 origin。
  useEffect(() => setCmd(bootstrapCommand()), []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // 剪贴板被浏览器拒了：命令本身可选可复制，不再额外弹提示。
    }
  };

  return (
    <div
      className={cn(
        "flex items-center gap-2 rounded-lg border border-line bg-surface-2/60 px-2.5 py-1.5",
        className,
      )}
    >
      <Terminal className="h-3.5 w-3.5 shrink-0 text-ink-3" aria-hidden="true" />
      <code className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-ink-2" title={cmd}>
        {cmd || "curl -fsSL <本站>/backend/bootstrap.sh | sh"}
      </code>
      <button
        type="button"
        onClick={copy}
        className="shrink-0 inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-ink-3 transition-colors hover:bg-surface-1 hover:text-ink"
        aria-label="复制接入命令"
      >
        {copied ? <Check className="h-3 w-3 text-ok" /> : <Copy className="h-3 w-3" />}
        {copied ? "已复制" : "复制"}
      </button>
    </div>
  );
}
