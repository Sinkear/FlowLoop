// 首页 = 新建（AI 工作台）页：打开 app 先看到"说一句话"的输入框。
// 2026-12 用户要求：新建页就是首页，工作台（统计/待办）退到 /dashboard。
// 用 server redirect 而不是 re-export：新建页有自己的 client 状态（类型、草稿、
// 对话 store），redirect 让 URL 和侧栏「新建」完全一致，刷新/分享都落在同一处。
import { redirect } from "next/navigation";

export default function Home() {
  redirect("/goals/new");
}
