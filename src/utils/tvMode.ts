/**
 * 手机版构建：固定非 TV 模式（纯触屏交互，不走电视焦点引擎 / TV 路由 / 方控学习链路）。
 */
export function getCachedIsTV(): boolean {
  return false
}

export function isTVResolved(): boolean {
  return true
}

export async function resolveIsTV(): Promise<boolean> {
  return false
}
