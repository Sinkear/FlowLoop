import { redirect } from "next/navigation";

// 「对话」已并入 AI 工作台（/goals/new?view=chat），旧地址只做跳转。
// 视图切换本身由 lib/workbench-view 的 store 驱动，保活层
// （components/chat-layer.tsx）订阅它显示，切换不会卸载 ACP 会话。
export default function ChatPage() {
  redirect("/goals/new?view=chat");
}
