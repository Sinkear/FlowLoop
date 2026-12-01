import { redirect } from "next/navigation";

// 独立的「实践库」页已拆除（2026-12）：实践改为直接挂在项目 / 小队 / 工作流
// 页的下半段（components/practice/practice-section.tsx），点一条实践就应用
// 到上方的列表里。这里只留跳转，避免旧书签直接 404。
export default function TemplatesPage() {
  redirect("/projects");
}
