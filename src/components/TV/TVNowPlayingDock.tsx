import { memo, useCallback, useState, type PropsWithChildren, type ReactNode } from 'react'
import { View, type LayoutChangeEvent, type TextStyle, type ViewStyle } from 'react-native'
import TVText from './TVText'
import { tvColors, tvSize } from '@/theme/tv'

interface Props {
  progressPercent: number
  now: string
  total: string
  light?: boolean
  style?: ViewStyle | ViewStyle[]
  controlsStyle?: ViewStyle | ViewStyle[]
  /** 布局模式：overlay=旧版按钮浮在右侧；inline=方案 D 常驻控制台，进度条在上、按钮行居中在下 */
  layout?: 'overlay' | 'inline'
  footer?: ReactNode
}

const TVNowPlayingDock = ({ progressPercent, now, total, light = false, style, controlsStyle, layout = 'overlay', footer, children }: PropsWithChildren<Props>) => {
  const [trackWidth, setTrackWidth] = useState(0)
  const ratio = Math.max(0, Math.min(progressPercent / 100, 1))
  const handleTrackLayout = useCallback((e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width
    if (w > 0) setTrackWidth(prev => (Math.abs(prev - w) > 0.5 ? w : prev))
  }, [])
  const isInline = layout === 'inline'

  return (
    <View style={[styles.root, isInline ? styles.rootInline : null, style]}>
      <View onLayout={handleTrackLayout} style={[styles.progressTrack, isInline ? styles.progressTrackInline : null, light ? styles.progressTrackLight : null]}>
        {trackWidth > 0 ? (
          <View
            style={[
              styles.progressBar,
              isInline ? styles.progressBarInline : null,
              light ? styles.progressBarLight : null,
              {
                width: trackWidth,
                transform: [{ translateX: -trackWidth * (1 - ratio) * 0.5 }, { scaleX: ratio }],
              },
            ]}
          />
        ) : null}
      </View>
      <View style={[styles.timeRow, isInline ? styles.timeRowInline : null]}>
        <TVText variant="caption" color={light ? '#374151' : 'rgba(255,255,255,0.66)'} style={isInline ? styles.timeTextInline : undefined}>{now}</TVText>
        <TVText variant="caption" color={light ? '#374151' : 'rgba(255,255,255,0.66)'} style={isInline ? styles.timeTextInline : undefined}>{total}</TVText>
      </View>
      <View style={[styles.controls, isInline ? styles.controlsInline : null, controlsStyle]}>{children}</View>
      {footer}
    </View>
  )
}

const styles: Record<string, ViewStyle | TextStyle> = {
  root: {
    position: 'relative',
    paddingTop: 0,
  },
  rootInline: {
    position: 'relative',
  },
  progressTrack: {
    height: tvSize(4),
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.18)',
    overflow: 'hidden',
  },
  progressTrackInline: {
    height: tvSize(5),
    backgroundColor: 'rgba(255,255,255,0.22)',
  },
  progressTrackLight: {
    backgroundColor: 'rgba(15,23,42,0.12)',
  },
  progressBar: {
    height: '100%',
    borderRadius: 999,
    backgroundColor: tvColors.text,
  },
  progressBarInline: {
    backgroundColor: '#ffffff',
  },
  progressBarLight: {
    backgroundColor: '#007AFF',
  },
  timeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: tvSize(6),
    opacity: 0.70,
  },
  timeRowInline: {
    marginTop: tvSize(8),
    opacity: 1,
  },
  timeTextInline: {
    fontSize: tvSize(13),
    lineHeight: tvSize(18),
  },
  controls: {
    position: 'absolute',
    marginTop: tvSize(8),
    flexDirection: 'column',
    alignItems: 'flex-end',
    justifyContent: 'center',
    gap: 0,
  },
  controlsInline: {
    position: 'relative',
    alignItems: 'center',
    marginTop: tvSize(16),
  },
}

export default memo(TVNowPlayingDock)
