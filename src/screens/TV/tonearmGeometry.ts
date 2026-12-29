export interface TonearmGeometry {
  pivotX: number
  pivotY: number
  pivotSize: number
  barWidth: number
  armLength: number
  playAngleDeg: number
  pauseAngleDeg: number
}

/**
 * 唱臂几何反算纯函数（零 RN 依赖，供单测与视图共用）：
 * - 唱片圆心 (ds/2, ds/2)，目标落点 (0.86*ds, 0.32*ds)，距圆心约 0.402*ds（标签半径 0.30*ds 与唱片外圈 0.5*ds 之间的纹槽区）；
 * - 转轴置于唱片右上方外缘 (1.08*ds, 0.06*ds)，避开顶部状态栏按钮；
 * - 由 (落点 - 转轴) 向量反算顺时针旋转角 θ：θ = atan2(-dx, dy)；暂停角向外退 22° 完全离开盘面。
 */
export const computeTonearmGeometry = (discSize: number): TonearmGeometry => {
  const ds = Math.max(80, discSize)
  const pivotX = Math.round(ds * 1.08)
  const pivotY = Math.round(ds * 0.06)
  const tipX = ds * 0.86
  const tipY = ds * 0.32
  const dx = tipX - pivotX
  const dy = tipY - pivotY
  const armLength = Math.max(40, Math.round(Math.hypot(dx, dy)))
  const playAngleDeg = Math.round(Math.atan2(-dx, dy) * (180 / Math.PI) * 10) / 10
  const pauseAngleDeg = Math.round((playAngleDeg - 22) * 10) / 10
  return {
    pivotX,
    pivotY,
    pivotSize: Math.max(40, Math.round(ds * 0.15)),
    barWidth: Math.max(9, Math.round(ds * 0.024)),
    armLength,
    playAngleDeg,
    pauseAngleDeg,
  }
}
