import { memo, useEffect, useMemo, useRef } from 'react'
import { Animated, Easing, View, type ViewStyle } from 'react-native'
import Image from '@/components/common/Image'
import { tvSize } from '@/theme/tv'

interface Props {
  pic?: string | null
  size: number
  labelSize: number
  isPlaying: boolean
  smoothMode?: boolean
  accentColor?: string
  isLight?: boolean
}

const RING_COUNT = 14
const ringFractions = Array.from({ length: RING_COUNT }, (_, i) => 0.41 + (i * 0.49) / (RING_COUNT - 1))

/**
 * 方案 D 黑胶唱机唱片组件：
 * - 多层同心纹槽圆环 + 中心封面标签（0.60 直径）+ 中心轴孔；
 * - 播放时原生驱动 360° 匀速旋转（26s/圈），暂停时保留当前角度平滑停下；
 * - 仅使用 View / Image transform，不依赖 SVG 或额外原生库。
 */
const TVVinylDisc = ({ pic, size, labelSize, isPlaying, smoothMode = false, accentColor, isLight = false }: Props) => {
  const spinAnim = useRef(new Animated.Value(0)).current
  const lastValueRef = useRef(0)
  const animRef = useRef<Animated.CompositeAnimation | null>(null)

  useEffect(() => {
    const id = spinAnim.addListener(({ value }) => {
      lastValueRef.current = value
    })
    return () => { spinAnim.removeListener(id) }
  }, [spinAnim])

  useEffect(() => {
    animRef.current?.stop()
    if (!isPlaying) return

    const durationPerTurn = 26000
    let active = true
    const runNext = () => {
      if (!active) return
      const from = ((lastValueRef.current % 1) + 1) % 1
      spinAnim.setValue(from)
      const anim = Animated.timing(spinAnim, {
        toValue: 1,
        duration: Math.max(150, (1 - from) * durationPerTurn),
        easing: Easing.linear,
        useNativeDriver: true,
      })
      animRef.current = anim
      anim.start(({ finished }) => {
        if (!active || !finished) return
        lastValueRef.current = 0
        runNext()
      })
    }
    runNext()
    return () => {
      active = false
      animRef.current?.stop()
    }
  }, [isPlaying, spinAnim])

  const rotate = useMemo(
    () => spinAnim.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] }),
    [spinAnim],
  )

  const innerRings = useMemo(() => ringFractions.map(f => {
    const s = Math.round(size * f)
    return (
      <View
        key={f}
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: (size - s) / 2,
          top: (size - s) / 2,
          width: s,
          height: s,
          borderRadius: s / 2,
          borderWidth: 1,
          borderColor: isLight ? 'rgba(255,255,255,0.07)' : 'rgba(255,255,255,0.055)',
        }}
      />
    )
  }), [isLight, size])

  const discBg = isLight ? '#1b1d22' : '#0e0f13'
  const glowRadius = size / 2 + tvSize(18)

  return (
    <View style={{ width: size, height: size }}>
      {/* 外圈柔光（多层大圆叠出柔和光晕，不用阴影扩散） */}
      {!smoothMode ? (
        <>
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: -tvSize(14),
              top: -tvSize(14),
              width: size + tvSize(28),
              height: size + tvSize(28),
              borderRadius: glowRadius,
              backgroundColor: accentColor || 'rgba(255,160,100,0.12)',
              opacity: 0.14,
            }}
          />
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: -tvSize(7),
              top: -tvSize(7),
              width: size + tvSize(14),
              height: size + tvSize(14),
              borderRadius: size / 2 + tvSize(7),
              backgroundColor: accentColor || 'rgba(255,160,100,0.18)',
              opacity: 0.12,
            }}
          />
        </>
      ) : null}
      <Animated.View
        style={[
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: discBg,
            borderWidth: tvSize(5),
            borderColor: '#06070a',
            alignItems: 'center',
            justifyContent: 'center',
            transform: [{ rotate }],
          } as ViewStyle,
        ]}
      >
        {innerRings}
        <View
          pointerEvents="none"
          style={{
            width: labelSize + tvSize(6),
            height: labelSize + tvSize(6),
            borderRadius: (labelSize + tvSize(6)) / 2,
            backgroundColor: '#141519',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
          }}
        >
          {pic ? (
            <Image
              url={pic}
              preferredSize={500}
              resizeMode="cover"
              style={{
                width: labelSize,
                height: labelSize,
                borderRadius: labelSize / 2,
              } as any}
            />
          ) : (
            <View style={{ width: labelSize, height: labelSize, borderRadius: labelSize / 2, backgroundColor: '#2a2d36', alignItems: 'center', justifyContent: 'center' }}>
              <TVTextFallback />
            </View>
          )}
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: labelSize / 2 - tvSize(7),
              top: labelSize / 2 - tvSize(7),
              width: tvSize(14),
              height: tvSize(14),
              borderRadius: tvSize(7),
              backgroundColor: discBg,
              borderWidth: 1,
              borderColor: 'rgba(255,255,255,0.25)',
            }}
          />
        </View>
      </Animated.View>
    </View>
  )
}

const TVTextFallback = () => (
  <View style={{ width: tvSize(20), height: tvSize(20), borderRadius: tvSize(10), backgroundColor: 'rgba(255,255,255,0.4)' }} />
)

export default memo(TVVinylDisc)
