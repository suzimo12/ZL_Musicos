import { memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react'
import { findNodeHandle, View, type TextStyle, type ViewStyle } from 'react-native'
import TVText from '@/components/TV/TVText'
import Focusable from '@/components/TV/Focusable'
import { showTVToast } from '@/components/TV/TVToast'
import { tvSize } from '@/theme/tv'
import type { TVPalette } from '@/theme/tvTheme'
import { subscribeMediaKeyLearn, updateCustomMediaKeys, getCustomMediaKeys } from '@/core/mediaKeyController'
import { isLearnableMediaKeyCode, type MediaKeyAction } from '../mediaKeyLogic'

type FocusNode = ComponentRef<typeof Focusable> | null

const ACTIONS: Array<{ id: MediaKeyAction, label: string }> = [
  { id: 'next', label: '下一曲' },
  { id: 'previous', label: '上一曲' },
  { id: 'toggle', label: '播放/暂停' },
]

interface Props {
  palette: TVPalette
  groupId: string
  isFirst: boolean
  prevKeyHandle?: number
  nextKeyHandle?: number
  activeTabHandle?: number
  onFocusRow: (groupId: string, key: 'tv.mediaKeyLearn') => void
  bindRef: (node: FocusNode) => void
  onReady: () => void
}

const labelById = (id: MediaKeyAction): string => {
  if (id === 'next') return '下一曲'
  if (id === 'previous') return '上一曲'
  return '播放/暂停'
}

const MediaKeyLearnRow = ({
  palette, groupId, isFirst, prevKeyHandle, nextKeyHandle, activeTabHandle, onFocusRow, bindRef, onReady,
}: Props) => {
  const [listeningAction, setListeningAction] = useState<MediaKeyAction | null>(null)
  const listeningRef = useRef<MediaKeyAction | null>(null)
  listeningRef.current = listeningAction

  const [customMap, setCustomMap] = useState<Record<number, MediaKeyAction>>(() => getCustomMediaKeys())

  useEffect(() => {
    onReady()
  }, [onReady])

  const onReadyRef = useRef(onReady)
  onReadyRef.current = onReady

  useEffect(() => {
    const unsub = subscribeMediaKeyLearn(keyCode => {
      const target = listeningRef.current
      if (!target) return
      if (!isLearnableMediaKeyCode(keyCode)) {
        showTVToast('方向键、OK、返回、音量键属于系统导航键，不能绑定为方控切歌键（可按方向键退出本次学习）')
        return
      }
      const next = { ...getCustomMediaKeys() }
      for (const k of Object.keys(next)) {
        if (next[Number(k)] === target) delete next[Number(k)]
      }
      next[keyCode] = target
      updateCustomMediaKeys(next)
      setCustomMap(next)
      setListeningAction(null)
      onReadyRef.current()
      showTVToast(`已绑定「${labelById(target)}」→ 按键码 ${keyCode}`, { tone: 'success' })
    })
    return unsub
  }, [])

  // 12s 学习超时自动退出
  useEffect(() => {
    if (!listeningAction) return
    const t = setTimeout(() => {
      setListeningAction(prev => {
        if (prev) showTVToast('未检测到方控按键，已退出学习（若被车机系统直接拦截，可尝试车机设置将方控媒体源设为第三方音乐）', { tone: 'warn' })
        return null
      })
    }, 12000)
    return () => clearTimeout(t)
  }, [listeningAction])

  const startLearn = useCallback((action: MediaKeyAction) => {
    setListeningAction(action)
    showTVToast(`请在 12 秒内按方向盘上的「${labelById(action)}」键`, { tone: 'default' })
  }, [])

  const handleClearAll = useCallback(() => {
    updateCustomMediaKeys({})
    setCustomMap({})
    showTVToast('已清除自定义方控映射（恢复标准媒体键默认行为）')
  }, [])

  const labelOf = (id: MediaKeyAction) => {
    const bound = Object.keys(customMap).find(k => customMap[Number(k)] === id)
    return bound ? `${labelById(id)}：${bound}` : `${labelById(id)}：未绑定`
  }

  const btnRefs = useRef<Array<FocusNode | null>>([null, null, null, null])
  const btnCbCache = useRef<Array<((n: FocusNode) => void) | null>>([null, null, null, null])
  const getBtnRef = useCallback((idx: number) => {
    let cb = btnCbCache.current[idx]
    if (!cb) {
      cb = (node: FocusNode) => { btnRefs.current[idx] = node }
      btnCbCache.current[idx] = cb
    }
    return cb
  }, [])
  const handle = (idx: number): number | undefined => {
    const n = btnRefs.current[idx]
    const h = n ? findNodeHandle(n) : null
    return h == null ? undefined : h
  }

  const upTarget = isFirst ? activeTabHandle : (prevKeyHandle ?? undefined)

  return (
    <View
      style={[styles.wrap, { backgroundColor: palette.cardBg, borderColor: listeningAction ? palette.focusRing : palette.border }]}
      onLayout={() => onReady()}
    >
      <View style={styles.textCol}>
        <TVText variant="cardTitle" color={palette.text} numberOfLines={1}>方控按键学习（车机专用）</TVText>
        <TVText variant="caption" color={palette.subtext} style={styles.desc} numberOfLines={2}>
          {listeningAction
            ? `请立即到方向盘上按「${labelById(listeningAction)}」键（12 秒超时自动退出）`
            : '选中下方功能按 OK 后，到方向盘上按对应按键即可自动识别编号并记忆。若超时无反应，说明方控信号被车机系统直接拦截。'}
        </TVText>
      </View>
      <View style={styles.btnCol}>
        {ACTIONS.map((a, idx) => {
          const isListening = listeningAction === a.id
          return (
            <Focusable
              key={a.id}
              ref={(node: FocusNode) => {
                getBtnRef(idx)(node)
                if (idx === 0) bindRef(node)
              }}
              style={[styles.btn, { backgroundColor: isListening ? palette.accentBg : palette.pillBg, borderColor: isListening ? palette.focusRing : palette.border }]}
              focusStyle={{ backgroundColor: palette.focusBg, borderColor: palette.focusBorder }}
              onTVFocusChange={focused => { if (focused) onFocusRow(groupId, 'tv.mediaKeyLearn') }}
              onPress={() => { startLearn(a.id) }}
              nextFocusUp={upTarget}
              nextFocusDown={nextKeyHandle ?? handle(idx)}
              nextFocusLeft={idx === 0 ? handle(0) : (handle(idx - 1) ?? handle(0))}
              nextFocusRight={idx < ACTIONS.length - 1 ? (handle(idx + 1) ?? handle(idx)) : (handle(3) ?? handle(idx))}
            >
              {focused => (
                <TVText variant="caption" color={focused ? palette.focusText : palette.text} style={styles.btnText} numberOfLines={1}>
                  {isListening ? '请按方向盘…' : labelOf(a.id)}
                </TVText>
              )}
            </Focusable>
          )
        })}
        <Focusable
          ref={getBtnRef(3) as any}
          style={[styles.btn, styles.clearBtn, { backgroundColor: palette.warnBg, borderColor: palette.warnBorder }]}
          focusStyle={{ backgroundColor: palette.focusWarnBg, borderColor: palette.focusBorder }}
          onTVFocusChange={focused => { if (focused) onFocusRow(groupId, 'tv.mediaKeyLearn') }}
          onPress={handleClearAll}
          nextFocusUp={upTarget}
          nextFocusDown={nextKeyHandle ?? handle(3)}
          nextFocusLeft={handle(2) ?? handle(3)}
          nextFocusRight={handle(3)}
        >
          {focused => (
            <TVText variant="caption" color={focused ? palette.focusWarnText : palette.warnText} style={styles.btnText} numberOfLines={1}>
              清除学习
            </TVText>
          )}
        </Focusable>
      </View>
    </View>
  )
}

const styles: Record<string, ViewStyle | TextStyle> = {
  wrap: {
    borderRadius: tvSize(20),
    borderWidth: 1,
    paddingHorizontal: tvSize(20),
    paddingVertical: tvSize(16),
    gap: tvSize(12),
  },
  textCol: { gap: tvSize(6) },
  desc: { lineHeight: tvSize(20) },
  btnCol: { flexDirection: 'row', flexWrap: 'wrap', gap: tvSize(8) },
  btn: {
    minHeight: tvSize(40),
    paddingHorizontal: tvSize(12),
    paddingVertical: tvSize(6),
    borderRadius: tvSize(12),
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearBtn: { minWidth: tvSize(86) },
  btnText: { fontSize: tvSize(14), fontWeight: '700' },
}

export default memo(MediaKeyLearnRow)
