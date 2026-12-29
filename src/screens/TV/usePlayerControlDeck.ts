/**
 * 播放页控制舱（方案 D：流光黑胶 + 常驻毛玻璃控制坞版）
 *
 * ── 按键语义总表（唯一权威，改动须同步 docs/DEVELOPMENT.md）────────────────
 * │ 状态                │ 左/右               │ OK                 │ 上/下/菜单       │ 返回          │
 * │ 全屏歌词·纯净态     │ 切上一/下一首(松键) │ 退出全屏(非按钮时) │ 呼出字号工具条/进按钮│ 退出全屏      │
 * │ 全屏歌词·工具条     │ 切换 A-/A+/退出     │ 步进字号/退出      │ ↑收起工具条      │ 先收起工具条  │
 * │ 常驻栏·歌词/背景焦点│ 切上一/下一首(松键) │ 暂停/播放          │ 聚焦暂停键       │ 退页(z=10)    │
 * │ 常驻栏·按钮焦点     │ 按钮间焦点移动      │ 执行按钮           │ 上下排按钮切换   │ 退页(z=10)    │
 * ─────────────────────────────────────────────────────────────────────
 * 方控媒体键（播放暂停/上一曲/下一曲）统一由 `@/core/mediaKeyController` 全局直达播放核心，此处不重复处理。
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { registerTVBack } from '@/components/TV/tvBackManager'
import { isTVDialogVisible } from '@/components/TV/TVDialog'
import { focusTVTargetByRef, isActiveTVFocusScope, isTVDialogActive } from '@/components/TV/tvFocusManager'
import { useNavigationComponentDidDisappear } from '@/navigation/hooks'
import type { useTVFocusRef } from '@/components/TV/useTVFocusRef'
import { useTVRemoteActions } from '@/utils/hooks/useTVRemoteActions'
import { debugLog, onTVRemoteEvent } from '@/utils/nativeModules/utils'
import { shouldDirectControlHandleKey } from './playerDirectControlGate'

export type FullscreenToolbarActionIndex = 0 | 1 | 2

const FS_TOOLBAR_AUTO_HIDE_MS = 4000

interface DeckOptions {
  componentId: string
  canPlay: boolean
  isPlay: boolean
  musicId: string | null | undefined
  playFocus: ReturnType<typeof useTVFocusRef>
  isFullscreenLyricAtMax?: boolean
  onTogglePlay: () => void
  onPrev: () => void
  onNext: () => void
  onStepFullscreenLyricSize?: (delta: -1 | 1) => void
}

export const usePlayerControlDeck = ({
  componentId,
  canPlay,
  isPlay,
  musicId,
  playFocus,
  isFullscreenLyricAtMax = false,
  onTogglePlay,
  onPrev,
  onNext,
  onStepFullscreenLyricSize,
}: DeckOptions) => {
  const callbacksRef = useRef({ onTogglePlay, onPrev, onNext, onStepFullscreenLyricSize })
  useEffect(() => { callbacksRef.current = { onTogglePlay, onPrev, onNext, onStepFullscreenLyricSize } })
  const isFullscreenLyricAtMaxRef = useRef(isFullscreenLyricAtMax)
  isFullscreenLyricAtMaxRef.current = isFullscreenLyricAtMax

  // 方案 D：主控制栏常驻显示，controlsVisible 恒为 true（保留字段兼容外层视图与直控门控判断）
  const controlsVisible = true
  const [hideKey, setHideKey] = useState(0)
  const controlFocusCountRef = useRef(0)
  const controlFocusTimeRef = useRef(0)
  const holdFiredRef = useRef({ left: false, right: false })

  const handleControlFocusChange = useCallback((focused: boolean) => {
    if (focused) {
      controlFocusCountRef.current += 1
      controlFocusTimeRef.current = Date.now()
    } else {
      controlFocusCountRef.current = Math.max(0, controlFocusCountRef.current - 1)
    }
  }, [])

  // ── 全屏歌词 + 底部浮层字号调节条（Issue #27）──
  const [fullscreenLyrics, setFullscreenLyrics] = useState(false)
  const [fsToolbarVisible, setFsToolbarVisible] = useState(false)
  const [fsToolbarFocusIndex, setFsToolbarFocusIndex] = useState<FullscreenToolbarActionIndex>(1)
  const fsToolbarVisibleRef = useRef(false)
  const fsToolbarFocusIndexRef = useRef<FullscreenToolbarActionIndex>(1)
  const fsToolbarTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const suppressSelectUpRef = useRef(false)
  const selectDownAtRef = useRef(0)
  const selectHoldRef = useRef(false)

  const clearFsToolbarTimer = useCallback(() => {
    if (fsToolbarTimerRef.current) {
      clearTimeout(fsToolbarTimerRef.current)
      fsToolbarTimerRef.current = null
    }
  }, [])

  const hideFsToolbar = useCallback(() => {
    clearFsToolbarTimer()
    fsToolbarVisibleRef.current = false
    setFsToolbarVisible(false)
  }, [clearFsToolbarTimer])

  const resetFsToolbarTimer = useCallback(() => {
    clearFsToolbarTimer()
    fsToolbarTimerRef.current = setTimeout(() => {
      fsToolbarTimerRef.current = null
      fsToolbarVisibleRef.current = false
      setFsToolbarVisible(false)
    }, FS_TOOLBAR_AUTO_HIDE_MS)
  }, [clearFsToolbarTimer])

  const openFsToolbar = useCallback((focusIndex?: FullscreenToolbarActionIndex) => {
    const initialIdx: FullscreenToolbarActionIndex = focusIndex ?? (isFullscreenLyricAtMaxRef.current ? 0 : 1)
    fsToolbarVisibleRef.current = true
    fsToolbarFocusIndexRef.current = initialIdx
    setFsToolbarFocusIndex(initialIdx)
    setFsToolbarVisible(true)
    resetFsToolbarTimer()
  }, [resetFsToolbarTimer])

  // 全屏歌词期间监听方向/OK：纯净态按 OK 退出全屏、按 ↓/菜单呼出字号条；工具条打开时按工具条规则响应。
  // 不再 setTVDialogActive(true)（全屏歌词内有上一曲/暂停/下一曲按钮需要接收焦点引擎导航）。
  useEffect(() => {
    if (!fullscreenLyrics) {
      hideFsToolbar()
      return
    }
    suppressSelectUpRef.current = true
    let sawExitSelectDown = false
    const unsub = onTVRemoteEvent(({ eventType, eventKeyAction, repeatCount }) => {
      if (!isActiveTVFocusScope(componentId) || isTVDialogVisible()) return

      if (!fsToolbarVisibleRef.current) {
        if ((eventType === 'down' || eventType === 'menu') && eventKeyAction === 0 && (repeatCount ?? 0) === 0) {
          sawExitSelectDown = false
          openFsToolbar()
          return
        }
        if (eventType !== 'select') return
        // 若焦点在全屏歌词的控制按钮上，OK 交给按钮自己的 Pressable 处理，不退出全屏
        if (controlFocusCountRef.current > 0) {
          sawExitSelectDown = false
          return
        }
        if (eventKeyAction === 0 && (repeatCount ?? 0) === 0) {
          sawExitSelectDown = true
        } else if (eventKeyAction === 1 && sawExitSelectDown) {
          sawExitSelectDown = false
          suppressSelectUpRef.current = true
          setFullscreenLyrics(false)
        }
        return
      }

      // 工具条可见态
      if (eventType === 'left' && eventKeyAction === 0) {
        const nextIdx = Math.max(0, fsToolbarFocusIndexRef.current - 1) as FullscreenToolbarActionIndex
        fsToolbarFocusIndexRef.current = nextIdx
        setFsToolbarFocusIndex(nextIdx)
        resetFsToolbarTimer()
        return
      }
      if (eventType === 'right' && eventKeyAction === 0) {
        const nextIdx = Math.min(2, fsToolbarFocusIndexRef.current + 1) as FullscreenToolbarActionIndex
        fsToolbarFocusIndexRef.current = nextIdx
        setFsToolbarFocusIndex(nextIdx)
        resetFsToolbarTimer()
        return
      }
      if (eventType === 'up' && eventKeyAction === 0 && (repeatCount ?? 0) === 0) {
        sawExitSelectDown = false
        hideFsToolbar()
        return
      }
      if ((eventType === 'down' || eventType === 'menu') && eventKeyAction === 0 && (repeatCount ?? 0) === 0) {
        resetFsToolbarTimer()
        return
      }
      if (eventType === 'select') {
        if (eventKeyAction === 0 && (repeatCount ?? 0) === 0) {
          const idx = fsToolbarFocusIndexRef.current
          if (idx === 0) {
            sawExitSelectDown = false
            callbacksRef.current.onStepFullscreenLyricSize?.(-1)
            resetFsToolbarTimer()
          } else if (idx === 1) {
            sawExitSelectDown = false
            callbacksRef.current.onStepFullscreenLyricSize?.(1)
            resetFsToolbarTimer()
          } else {
            sawExitSelectDown = true
          }
        } else if (eventKeyAction === 1 && sawExitSelectDown) {
          sawExitSelectDown = false
          suppressSelectUpRef.current = true
          hideFsToolbar()
          setFullscreenLyrics(false)
        }
      }
    })
    return () => {
      clearFsToolbarTimer()
      unsub()
    }
  }, [clearFsToolbarTimer, componentId, fullscreenLyrics, hideFsToolbar, openFsToolbar, resetFsToolbarTimer])

  useNavigationComponentDidDisappear(componentId, useCallback(() => {
    hideFsToolbar()
    setFullscreenLyrics(false)
  }, [hideFsToolbar]))

  // ── 返回键（z=100）：全屏工具条 > 退出全屏歌词；其余交导航返回退页（控制栏常驻无需收起）──
  const fullscreenLyricsRef = useRef(fullscreenLyrics)
  useEffect(() => { fullscreenLyricsRef.current = fullscreenLyrics }, [fullscreenLyrics])
  useEffect(() => {
    return registerTVBack({
      z: 100,
      componentId,
      handler: () => {
        if (fullscreenLyricsRef.current) {
          if (fsToolbarVisibleRef.current) {
            debugLog('back键: 收起全屏歌词字号工具条')
            hideFsToolbar()
            return true
          }
          debugLog('back键: 退出全屏歌词')
          setFullscreenLyrics(false)
          return true
        }
        return false
      },
    })
  }, [componentId, hideFsToolbar])

  // ── 聚焦暂停键（按 ↑ / ↓ / 菜单键或触发控制操作时）──
  const focusPlayButton = useCallback(() => {
    if (controlFocusCountRef.current > 0) return
    let tries = 0
    const tick = () => {
      if (controlFocusCountRef.current > 0) return
      if (playFocus.ref.current) {
        void focusTVTargetByRef(playFocus.ref.current)
        return
      }
      if (++tries > 10) return
      setTimeout(tick, 50)
    }
    requestAnimationFrame(tick)
  }, [playFocus.ref])

  // 菜单键 / 上下键聚焦暂停键（上下键在非全屏歌词态先让焦点引擎尝试垂直移动，若无候选再聚焦暂停键）
  useTVRemoteActions({
    menu: () => {
      if (fullscreenLyricsRef.current) return
      focusPlayButton()
    },
  }, componentId, { enabled: true })

  // ── 直控层：OK=暂停/播放（焦点不在按钮时），左右=切歌（焦点不在按钮时，松键、长按只记账）──
  const canPlayRef = useRef(canPlay)
  useEffect(() => { canPlayRef.current = canPlay }, [canPlay])
  useEffect(() => {
    return onTVRemoteEvent(({ eventType, eventKeyAction, repeatCount }) => {
      const isSeekKey = eventType === 'left' || eventType === 'right'
      const isSelectKey = eventType === 'select'
      if (!isSeekKey && !isSelectKey) return
      if (isSelectKey) {
        if (eventKeyAction === 0 && repeatCount === 0) {
          selectDownAtRef.current = Date.now()
          selectHoldRef.current = false
          suppressSelectUpRef.current = isTVDialogActive()
        } else if (eventKeyAction === 0 && (repeatCount ?? 0) > 0) {
          selectHoldRef.current = true
        }
      }
      if (!shouldDirectControlHandleKey({
        canPlay: canPlayRef.current,
        focusOnControl: controlFocusCountRef.current > 0,
        isSeekKey,
        controlsVisible: false,
        msSinceControlFocus: Date.now() - controlFocusTimeRef.current,
        isActiveScreen: isActiveTVFocusScope(componentId),
        dialogActive: isTVDialogActive() || isTVDialogVisible(),
        fullscreenLyrics: fullscreenLyricsRef.current && fsToolbarVisibleRef.current,
      })) {
        if (isSelectKey && eventKeyAction === 1) {
          selectHoldRef.current = false
          suppressSelectUpRef.current = false
        }
        return
      }
      if (isSelectKey) {
        if (eventKeyAction === 1) {
          const heldTooLong = selectDownAtRef.current > 0 && Date.now() - selectDownAtRef.current >= 500
          const shouldIgnore = selectHoldRef.current || suppressSelectUpRef.current || heldTooLong
          selectHoldRef.current = false
          suppressSelectUpRef.current = false
          if (!shouldIgnore) callbacksRef.current.onTogglePlay()
        }
        return
      }
      const dir = eventType === 'left' ? 'left' : 'right'
      if (eventKeyAction === 0 && (repeatCount ?? 0) > 0) {
        holdFiredRef.current[dir] = true
      } else if (eventKeyAction === 0) {
        holdFiredRef.current[dir] = false
      } else if (eventKeyAction === 1) {
        if (holdFiredRef.current[dir]) {
          holdFiredRef.current[dir] = false
          return
        }
        if (eventType === 'left') callbacksRef.current.onPrev()
        else callbacksRef.current.onNext()
      }
    })
  }, [componentId])

  // ── 切歌锁存（取新歌链接期间维持播放态图标，8s 兜底）──
  const lastPlayingAtRef = useRef(0)
  const pendingPlayRef = useRef(false)
  const [pendingPlay, setPendingPlay] = useState(false)
  const prevMusicIdRef = useRef(musicId)
  useEffect(() => {
    if (!isPlay) return
    lastPlayingAtRef.current = Date.now()
    if (pendingPlayRef.current) {
      pendingPlayRef.current = false
      setPendingPlay(false)
    }
  }, [isPlay])
  useEffect(() => {
    if (musicId === prevMusicIdRef.current) return
    prevMusicIdRef.current = musicId
    if (!musicId) return
    if (Date.now() - lastPlayingAtRef.current > 5000) return
    pendingPlayRef.current = true
    setPendingPlay(true)
    const timer = setTimeout(() => {
      pendingPlayRef.current = false
      setPendingPlay(false)
    }, 8000)
    return () => { clearTimeout(timer) }
  }, [musicId])
  const showAsPlaying = isPlay || pendingPlay

  // 兼容外层视图字段（原控制栏显隐再平衡不再需要位移）
  void setHideKey

  return {
    controlsVisible,
    hideKey,
    revealControls: () => { },
    handleControlFocusChange,
    focusPlayButton,
    fullscreenLyrics,
    setFullscreenLyrics,
    fsToolbarVisible,
    fsToolbarFocusIndex,
    openFsToolbar,
    hideFsToolbar,
    resetFsToolbarTimer,
    showAsPlaying,
  }
}
