/**
 * 全局方控 / 媒体键中枢（车机方向盘切歌与播放暂停唯一分发器）。
 *
 * 为什么需要它：
 * 原实现把 `playPause` / `previous` / `next` 分散交给「当前页面」的 useTVRemoteActions 处理，
 * 导致：① 只在播放页能切歌，首页/歌单页按方控上下曲完全无反应；
 *       ② 多个页面把 `playPause` 绑成「跳转播放页」或「重播列表第一首」；
 *       ③ 车机方控只发 ACTION_DOWN 时，`useTVRemoteActions` 只认 ACTION_UP 而漏键；
 *       ④ Activity 未消费媒体键，事件穿透给系统 MediaSession 造成二次触发。
 *
 * 本模块统一收口：
 * - `useTVRemoteActions` 不再处理媒体键（只保留方向/OK/菜单等遥控导航键）；
 * - 本控制器监听 `onTVRemoteEvent`（Activity 前台直发）与自定义方控按键事件，做 350ms 去重；
 * - App 退后台时的 MediaSession 回调仍由 `plugins/player/service.ts` 直接处理（切歌/暂停），
 *   若前后台切换交界 350ms 内重复到达，由本模块的 `runMediaKeyAction` 时间窗去重兜底。
 */
import { AppState } from 'react-native'
import { pause, play, playNext, playPrev, togglePlay } from '@/core/player/player'
import { debugLog, onTVCustomKeyEvent, onTVRemoteEvent, setCustomMediaKeyCodes } from '@/utils/nativeModules/utils'
import { isTVDialogVisible } from '@/components/TV/TVDialog'
import { isTVDialogActive } from '@/components/TV/tvFocusManager'
import settingState from '@/store/setting/state'
import playerState from '@/store/player/state'
import { updateSetting } from '@/core/common'
import {
  createMediaKeyDeduper,
  parseCustomMediaKeyMap,
  serializeCustomMediaKeyMap,
  type MediaKeyAction,
} from '@/screens/TV/mediaKeyLogic'

let started = false
let customMap = parseCustomMediaKeyMap(settingState.setting['tv.customMediaKeys'] as string | undefined)
let overlayAllowsMediaKeys = false

const deduper = createMediaKeyDeduper()
// 前后台交界 / 多通道并发去重（防止 Activity 处理过的 DOWN 紧接着 TrackPlayer 后台 Remote 又处理一次）
const lastExecutedAt: Record<MediaKeyAction, number> = {
  toggle: 0,
  play: 0,
  pause: 0,
  next: 0,
  previous: 0,
}

type KeyLearnHandler = (keyCode: number) => void
const keyLearnListeners = new Set<KeyLearnHandler>()

export const subscribeMediaKeyLearn = (fn: KeyLearnHandler): (() => void) => {
  keyLearnListeners.add(fn)
  return () => { keyLearnListeners.delete(fn) }
}

export const setMediaKeyOverlayAllowsMedia = (allow: boolean) => {
  overlayAllowsMediaKeys = allow
}

export const updateCustomMediaKeys = (nextMap: Record<number, MediaKeyAction>) => {
  customMap = { ...nextMap }
  const json = serializeCustomMediaKeyMap(customMap)
  void updateSetting({ 'tv.customMediaKeys': json })
  const codes = Object.keys(customMap).map(k => Number(k)).filter(n => Number.isInteger(n) && n > 0)
  setCustomMediaKeyCodes(codes)
  debugLog(`[方控] 自定义按键映射已更新: ${json}`)
}

export const getCustomMediaKeys = (): Record<number, MediaKeyAction> => ({ ...customMap })

export const runMediaKeyAction = (action: MediaKeyAction, source: string): boolean => {
  // 手机版：通知栏/锁屏/蓝牙耳机媒体键必须始终可用，不受车机方控开关影响
  if (settingState.setting['tv.steeringWheelControl'] === false && require('@/utils/tvMode').getCachedIsTV()) return false
  const now = Date.now()
  // 跨通道兜底去重：同一动作 300ms 内只执行一次（保证上一曲/下一曲不会一按跳两首）
  if (now - lastExecutedAt[action] < 300) return false
  lastExecutedAt[action] = now

  if (!playerHasTrack() && action !== 'pause') {
    debugLog(`[方控] 收到 ${action}（${source}），当前无曲目可播`)
    return false
  }
  debugLog(`[方控] 执行 ${action}（来源：${source}）`)
  switch (action) {
    case 'toggle': togglePlay(); break
    case 'play': play(); break
    case 'pause': void pause(); break
    case 'next': void playNext(); break
    case 'previous': void playPrev(); break
  }
  return true
}

function playerHasTrack(): boolean {
  return Boolean(playerState.musicInfo?.id)
}

export const startMediaKeyController = () => {
  if (started) return
  started = true

  customMap = parseCustomMediaKeyMap(settingState.setting['tv.customMediaKeys'] as string | undefined)
  setCustomMediaKeyCodes(Object.keys(customMap).map(Number).filter(n => Number.isInteger(n) && n > 0))

  // ① 前台按键管线（MainActivity.dispatchKeyEvent 直发，已消费不会穿透给系统）
  // 若当前处于全屏歌词等让焦点引擎让路的场景，仍允许专用媒体键生效（由原逻辑安全门控）
  onTVRemoteEvent(({ eventType, eventKeyAction, repeatCount, keyCode }) => {
    if (isTVDialogVisible()) return
    if (isTVDialogActive() && !overlayAllowsMediaKeys) {
      const isMedia = eventType === 'playPause' || eventType === 'play' || eventType === 'pause'
        || eventType === 'next' || eventType === 'previous' || eventType === 'rewind' || eventType === 'fastForward' || eventType === 'stop'
      if (!isMedia) return
    }

    const action = deduper.push({
      eventType,
      eventKeyAction,
      repeatCount: repeatCount ?? 0,
      keyCode,
      nowMs: Date.now(),
      customMap,
    })
    if (!action) return
    // 系统输入法激活期间，非媒体键不劫持；媒体键仍允许切歌
    runMediaKeyAction(action, `前台按键 keyCode=${keyCode ?? '-'} ${eventType}`)
  })

  // ② 自定义方控按键（吉利等 OEM 私有键码学习后由此分发）
  onTVCustomKeyEvent(({ keyCode, action, repeatCount, handled }) => {
    if (action === 0 && repeatCount === 0) {
      for (const fn of keyLearnListeners) fn(keyCode)
    }
    if (!handled || action !== 0) return
    const mapped = customMap[keyCode]
    if (!mapped) return
    if (isTVDialogVisible()) return
    if (isTVDialogActive() && !overlayAllowsMediaKeys) return
    const dedupAction = deduper.push({
      eventType: 'customMediaKey',
      eventKeyAction: action,
      repeatCount: repeatCount ?? 0,
      keyCode,
      nowMs: Date.now(),
      customMap,
    })
    if (dedupAction) runMediaKeyAction(dedupAction, `自定义方控键 ${keyCode}`)
  })

  // ③ App 重新回前台时清理去重器，避免休眠/后台按键污染
  AppState.addEventListener('change', state => {
    if (state === 'active') deduper.reset()
  })

  debugLog('[方控] 全局媒体键控制器已启动（全页面支持切歌/暂停）')
}
