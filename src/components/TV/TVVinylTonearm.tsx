import { memo, useEffect, useRef } from 'react'
import { Animated, Easing, View } from 'react-native'
import { computeTonearmGeometry } from '@/screens/TV/tonearmGeometry'

/**
 * 方案 D 黑胶唱臂（绕右上角转轴精确摆动）：
 * - 转轴圆盘固定在 (pivotX, pivotY) 不动；
 * - 旋转容器几何中心恰为转轴点，金属杆位于容器下半段，绕中心 rotate(θ) 时杆顶始终钉在转轴圆心。
 */
const TVVinylTonearm = ({ discSize, isPlaying }: { discSize: number, isPlaying: boolean }) => {
  const geo = computeTonearmGeometry(discSize)
  const anim = useRef(new Animated.Value(isPlaying ? 1 : 0)).current
  useEffect(() => {
    Animated.timing(anim, {
      toValue: isPlaying ? 1 : 0,
      duration: 520,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start()
  }, [anim, isPlaying])

  const rotate = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [`${geo.pauseAngleDeg}deg`, `${geo.playAngleDeg}deg`],
  })

  const { pivotX, pivotY, pivotSize, barWidth, armLength } = geo
  const headW = Math.round(barWidth * 3.0)
  const headH = Math.round(barWidth * 4.0)

  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width: discSize, height: discSize }}>
      {/* 转轴圆盘 */}
      <View
        style={{
          position: 'absolute',
          left: pivotX - pivotSize / 2,
          top: pivotY - pivotSize / 2,
          width: pivotSize,
          height: pivotSize,
          borderRadius: pivotSize / 2,
          backgroundColor: '#eef1f7',
          borderWidth: Math.max(5, Math.round(pivotSize * 0.2)),
          borderColor: '#a6adbe',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <View style={{ width: Math.round(pivotSize * 0.3), height: Math.round(pivotSize * 0.3), borderRadius: pivotSize, backgroundColor: '#8b93a6' }} />
      </View>

      {/* 可旋转悬臂：容器中心=转轴点，杆位于容器下半段 */}
      <Animated.View
        style={{
          position: 'absolute',
          left: pivotX - barWidth / 2,
          top: pivotY - armLength,
          width: barWidth,
          height: armLength * 2,
          transform: [{ rotate }],
        }}
      >
        <View
          style={{
            position: 'absolute',
            left: 0,
            top: armLength,
            width: barWidth,
            height: armLength,
            borderRadius: barWidth / 2,
            backgroundColor: '#d9dfeb',
            borderLeftWidth: Math.max(2, Math.round(barWidth * 0.25)),
            borderLeftColor: '#ffffff',
          }}
        >
          <View
            style={{
              position: 'absolute',
              left: (barWidth - headW) / 2,
              top: armLength - barWidth,
              width: headW,
              height: headH,
              borderRadius: Math.max(3, Math.round(barWidth * 0.6)),
              backgroundColor: '#eef1f7',
              borderWidth: 2,
              borderColor: '#9ea6b8',
            }}
          >
            <View style={{ position: 'absolute', left: headW * 0.3, bottom: -4, width: Math.max(3, Math.round(barWidth * 0.7)), height: 6, backgroundColor: '#2b2f3a', borderRadius: 1 }} />
          </View>
        </View>
      </Animated.View>
    </View>
  )
}

export default memo(TVVinylTonearm)
