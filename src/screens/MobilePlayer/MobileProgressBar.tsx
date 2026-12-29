import { memo, useCallback, useRef, useState } from 'react'
import { PanResponder, View, type ViewStyle } from 'react-native'
import { useDrag } from '@/utils/hooks'
import { useProgress, useStatusText } from '@/store/player/hook'
import Text from '@/components/common/Text'

/**
 * 方案 D 手机播放页专用进度条：
 * - 白球滑块 + 半透明白色轨道，适配深色黑胶氛围；
 * - 点击跳转到指定位置、拖动实时预览进度；
 * - 独立订阅 useProgress，每秒只重绘进度条，不带着整棵播放页重渲染。
 */
export const MobileProgressBar = memo(() => {
  const { maxPlayTimeStr, nowPlayTimeStr, progress, maxPlayTime } = useProgress()
  const statusText = useStatusText()
  const [draging, setDraging] = useState(false)
  const [dragProgress, setDragProgress] = useState(0)
  const durationRef = useRef(maxPlayTime)
  durationRef.current = maxPlayTime

  const onSetProgress = useCallback((p: number) => {
    global.app_event.setProgress(p * durationRef.current)
  }, [])

  const { onLayout, onDragStart, onDragEnd, onDrag } = useDrag(onSetProgress, setDraging, setDragProgress)
  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponderCapture: () => true,
      onMoveShouldSetPanResponderCapture: () => true,
      onPanResponderGrant: (evt, gs) => onDragStart(gs.dx, evt.nativeEvent.locationX),
      onPanResponderMove: (_evt, gs) => onDrag(gs.dx),
      onPanResponderRelease: () => onDragEnd(),
      onPanResponderTerminate: () => onDragEnd(),
    }),
  ).current

  const shownProgress = draging ? dragProgress : Math.max(0, Math.min(1, progress))
  const pct = `${(shownProgress * 100).toFixed(2)}%`

  return (
    <View>
      <View style={styles.pressArea}>
        <View onLayout={onLayout} style={styles.trackArea}>
          <View style={styles.trackBg} />
          <View style={[styles.trackFill, { width: pct as `${number}%` }]}>
            <View style={styles.knob} />
          </View>
        </View>
        <View style={StyleSheetAbsoluteFill} {...panResponder.panHandlers} />
      </View>
      <View style={styles.timeRow}>
        <Text size={12} color="rgba(255,255,255,0.68)">{nowPlayTimeStr}</Text>
        {statusText && statusText !== '已暂停' && statusText !== '正在播放' ? (
          <Text size={11} numberOfLines={1} color="rgba(255,216,120,0.85)" style={styles.statusHint}>{statusText}</Text>
        ) : null}
        <Text size={12} color="rgba(255,255,255,0.68)">{maxPlayTimeStr}</Text>
      </View>
    </View>
  )
})

const StyleSheetAbsoluteFill: ViewStyle = { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }

const styles: Record<string, ViewStyle | any> = {
  pressArea: { height: 30, justifyContent: 'center' },
  trackArea: { height: 4, borderRadius: 2 },
  trackBg: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.22)' },
  trackFill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 2, backgroundColor: '#ffffff' },
  knob: {
    position: 'absolute',
    right: -8,
    top: -6,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: '#ffffff',
    elevation: 4,
  },
  timeRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 2 },
  statusHint: { flex: 1, textAlign: 'center', marginHorizontal: 8 },
}
