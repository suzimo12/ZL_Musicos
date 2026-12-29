/**
 * 方控 / 媒体键全局路由纯逻辑（零 React Native 依赖，有单测）。
 *
 * 支持三种按键来源统一去重：
 * ① Activity.dispatchKeyEvent 直发的前台媒体键（车机方控模块常只发 ACTION_DOWN，或 DOWN+UP 都给）
 * ② Android MediaSession（TrackPlayer）后台/车机媒体中心派发的 Remote* 回调
 * ③ 用户在「偏好 → 方控按键学习」中为吉利/其他 OEM 私有按键码绑定的自定义键码
 */

export type MediaKeyAction = 'toggle' | 'play' | 'pause' | 'next' | 'previous'

export interface MediaKeyEventLike {
  eventType: string
  eventKeyAction: number
  repeatCount: number
  keyCode: number
}

export const DEFAULT_MEDIA_KEYCODE_MAP: Record<string, MediaKeyAction> = {
  '85': 'toggle', // KEYCODE_MEDIA_PLAY_PAUSE
  '126': 'play', // KEYCODE_MEDIA_PLAY
  '127': 'pause', // KEYCODE_MEDIA_PAUSE
  '87': 'next', // KEYCODE_MEDIA_NEXT
  '88': 'previous', // KEYCODE_MEDIA_PREVIOUS
  '90': 'next', // KEYCODE_MEDIA_FAST_FORWARD（车机方控右拨杆常发此码）
  '89': 'previous', // KEYCODE_MEDIA_REWIND（车机方控左拨杆常发此码）
  '86': 'pause', // KEYCODE_MEDIA_STOP（停止媒体键在方控上应执行暂停，绝不退出 App）
  '79': 'toggle', // KEYCODE_HEADSETHOOK（单线控耳机键）
}

/** 无法区分时返回 null 表示该按键不是媒体键 */
export const resolveMediaKeyActionFromEventType = (eventType: string): MediaKeyAction | null => {
  switch (eventType) {
    case 'playPause': return 'toggle'
    case 'play': return 'play'
    case 'pause': return 'pause'
    case 'next':
    case 'fastForward': return 'next'
    case 'previous':
    case 'rewind': return 'previous'
    case 'stop': return 'pause'
    default: return null
  }
}

export const parseCustomMediaKeyMap = (raw: string | null | undefined): Record<number, MediaKeyAction> => {
  if (!raw || typeof raw !== 'string') return {}
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const out: Record<number, MediaKeyAction> = {}
    for (const [k, v] of Object.entries(parsed ?? {})) {
      const code = Number(k)
      if (!isLearnableMediaKeyCode(code)) continue
      if (v === 'toggle' || v === 'play' || v === 'pause' || v === 'next' || v === 'previous') {
        out[code] = v
      }
    }
    return out
  } catch {
    return {}
  }
}

export const serializeCustomMediaKeyMap = (map: Record<number, MediaKeyAction>): string => JSON.stringify(map)

export const resolveActionFromKeyCode = (
  keyCode: number,
  customMap: Record<number, MediaKeyAction> = {},
): MediaKeyAction | null => {
  if (customMap[keyCode]) return customMap[keyCode]
  return DEFAULT_MEDIA_KEYCODE_MAP[String(keyCode)] ?? null
}

export interface MediaKeyDeduperState {
  lastAction: MediaKeyAction | null
  lastAtMs: number
}

export const INITIAL_MEDIA_KEY_DEDUPER: MediaKeyDeduperState = { lastAction: null, lastAtMs: 0 }

export const MEDIA_KEY_DEDUP_WINDOW_MS = 350

/** 禁止绑定的系统导航键码（防止方控学习时误把遥控方向/OK/返回/音量键绑定成切歌而丢失控制） */
export const NON_LEARNABLE_KEYCODES = new Set<number>([
  3, 4, 5, 6, 19, 20, 21, 22, 23, 24, 25, 26, 66, 82, 187,
])

export const isLearnableMediaKeyCode = (keyCode: number): boolean => (
  Number.isInteger(keyCode) && keyCode > 0 && !NON_LEARNABLE_KEYCODES.has(keyCode)
)

/**
 * 便捷去重器实例工厂：维护已消费的 DOWN 时间戳，供控制器与测试直接使用。
 */
export const createMediaKeyDeduper = () => {
  let state: MediaKeyDeduperState = { ...INITIAL_MEDIA_KEY_DEDUPER }
  const lastDownByKey = new Map<string, number>()
  const upOnlyKeys = new Set<string>()

  return {
    push(event: { eventType: string, eventKeyAction: number, repeatCount: number, keyCode?: number, nowMs: number, customMap?: Record<number, MediaKeyAction> }): MediaKeyAction | null {
      if (event.repeatCount > 0) return null
      const keyId = `${event.keyCode ?? event.eventType}`
      const action = (event.keyCode && resolveActionFromKeyCode(event.keyCode, event.customMap))
        ?? resolveMediaKeyActionFromEventType(event.eventType)
      if (!action) return null

      if (event.eventKeyAction === 1) {
        const lastDownAt = lastDownByKey.get(keyId) ?? -Infinity
        // 若本键从未在 1s 内处理过 DOWN，或已被识别为「纯 UP 设备」，则在 UP 触发
        if (!upOnlyKeys.has(keyId) && event.nowMs - lastDownAt < 1000) {
          return null
        }
        if (!upOnlyKeys.has(keyId)) upOnlyKeys.add(keyId)
      } else if (event.eventKeyAction === 0) {
        // 如果该键后来又有了正常 DOWN，则移除纯 UP 标记恢复标准行为
        upOnlyKeys.delete(keyId)
        lastDownByKey.set(keyId, event.nowMs)
      }

      if (action === state.lastAction && event.nowMs - state.lastAtMs < MEDIA_KEY_DEDUP_WINDOW_MS) {
        return null
      }
      state = { lastAction: action, lastAtMs: event.nowMs }
      return action
    },
    reset() {
      state = { ...INITIAL_MEDIA_KEY_DEDUPER }
      lastDownByKey.clear()
      upOnlyKeys.clear()
    },
  }
}
