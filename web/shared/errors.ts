// Keys are the original Chinese messages. Numbered placeholders may be reordered.
const hubErrors: Readonly<Record<string, string>> = {
  "无法保存，请检查输入或刷新后再试": "Could not save. Check your input or refresh and try again.",
  "节点不存在": "Node not found",
  "写入失败": "Write failed",
  "没有这个接口": "Endpoint not found",
  "节点设置无效": "Invalid node settings",
  "任务参数有误，请检查地址、端口和间隔": "Check the task address, port and interval.",
  "备份失败": "Backup failed",
  "整理失败": "Compaction failed",
  "RootBeat Hub 暂不提供此接口": "RootBeat Hub does not support this endpoint yet.",
  "尝试过多，请稍后重试": "Too many attempts. Try again later.",
  "密码错误": "Incorrect password",
  "需要登录后查看": "Sign in to view this page.",
  "历史查询失败": "History query failed",
  "需要从本站发起请求": "Send this request from the same site.",
  "需要 JSON 对象": "Expected a JSON object.",
  "节点读取失败": "Could not load nodes.",
  "需要登录": "Sign in required"
}

// Errors can remain on screen across a language change. Resolve known Hub
// responses in either language without rewriting unknown proxy messages.
const originals = new Map(Object.entries(hubErrors).map(([original, text]) => [text, original]))
export function hubErrorFor(locale: () => string) {
  return (text: string) => locale() === "en-US"
    ? Object.hasOwn(hubErrors, text) ? hubErrors[text] ?? text : text
    : originals.get(text) ?? text
}
