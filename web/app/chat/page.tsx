// 「对话」页本身不渲染内容：ChatWorkbench 住在布局里的保活层
// （components/chat-layer.tsx），/chat 只是让它显形，切页不卸载才不会杀掉
// 机器侧 ACP 会话。
export default function ChatPage() {
  return null;
}
