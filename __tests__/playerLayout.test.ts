import { test, eq, ok } from './harness'
import { buildPlayerLayout } from '../src/screens/TV/playerLayout'
import { computeTonearmGeometry } from '../src/screens/TV/tonearmGeometry'

test('方案 D 竖屏（博越 L 13.2 寸 900×1200 逻辑尺寸）：黑胶居中、左下歌词在控制台上方、所有区域不重叠不出屏', () => {
  const l = buildPlayerLayout(900, 1200, { scale: 1 })
  eq(l.isPortrait, true)
  ok(l.discSize > 250 && l.discSize <= 900 - l.padX * 2, `黑胶直径应合理适配，实际 ${l.discSize}`)
  eq(l.albumColumn.left, Math.round((900 - l.discSize) / 2), '黑胶水平居中')
  ok(l.albumColumn.top > 0 && l.albumColumn.top + l.discSize < l.lyricColumn.top, '黑胶位于歌词上方且不重叠')
  ok(l.songIdentityTop >= l.albumColumn.top + l.discSize, '歌名位于黑胶下方')
  ok(l.lyricColumn.top >= l.songIdentityTop + l.songIdentityHeight, '歌词位于歌名信息块下方不重叠')
  ok(l.lyricColumn.top + l.lyricColumn.height <= 1200 - l.dockOverlay.bottom - 220, '歌词区位于常驻控制坞上方')
  // 5 行歌词（当前行 ±2，含翻译）所需高度：active(行高+16) + 2×near(行高+10) + 2×far(行高+10) + 翻译行高 + 6
  const lyricNeeded = l.lyricTextActive.lineHeight + 16 + (l.lyricTextNear.lineHeight + 10) * 2 + (l.lyricTextFar.lineHeight + 10) * 2 + Math.round(l.translation.fontSize * 1.38) + 6
  ok(l.lyricColumn.height >= lyricNeeded, `歌词区应放得下 5 行，实际 ${l.lyricColumn.height} < 需要 ${lyricNeeded}`)
  eq(l.lyricColumn.left, l.padX, '歌词左对齐在页边距处')
  ok(l.dockOverlay.left >= 0 && l.dockOverlay.right > 0 && l.dockOverlay.left === l.dockOverlay.right)
  ok(l.dockOverlay.left >= l.padX - 1 && l.dockOverlay.left === l.dockOverlay.right && l.dockOverlay.left > 0, '控制台左右边距对称且不出屏')
  ok(l.controlPrimary > l.controlSmall, '暂停播放键最大')
})

test('方案 D 竖屏（极窄逻辑宽 720×960）：黑胶自动缩小、不出现负数歌词高度', () => {
  const l = buildPlayerLayout(720, 960, { scale: 1 })
  eq(l.isPortrait, true)
  ok(l.discSize >= 180, `窄屏黑胶尺寸仍可用，实际 ${l.discSize}`)
  ok(l.albumColumn.left >= 0, '黑胶左边距非负')
  ok(l.albumColumn.left + l.discSize <= 720, '黑胶右边界不出屏')
  ok(l.lyricColumn.height > 0, '歌词区高度为正')
})

test('方案 D 横屏（1280×720 / 1920×1080）：封面方形黑胶、歌词居右、控制坞左右不出屏', () => {
  const l = buildPlayerLayout(1280, 720, { scale: 1 })
  eq(l.isPortrait, false)
  eq(l.coverStage.width, l.coverStage.height, '黑胶为正方形圆形')
  ok(l.lyricColumn.left >= l.albumColumn.left + l.discSize, '歌词列在黑胶右侧不重叠')
  ok(l.lyricColumn.left + l.lyricColumn.width <= 1280, '歌词右边界不出屏')
  ok(l.dockOverlay.left > 0 && l.dockOverlay.right > 0 && l.dockOverlay.left === l.dockOverlay.right, '控制坞左右边距对称且不出屏')

  const l1080 = buildPlayerLayout(1920, 1080, { scale: 1 })
  ok(l1080.discSize >= l.discSize, '更高屏幕下黑胶不小于 720p')
})

test('edgeInset 不为负（超宽屏内容不出屏）', () => {
  const wide = buildPlayerLayout(2000, 800, { scale: 1 })
  ok(wide.edgeInset >= 0)
  ok(wide.dockOverlay.left >= 0 && wide.dockOverlay.right >= 0)
})

test('方案 D 唱臂几何反算：播放态唱头精准落在纹槽半径带，暂停态退离盘面', () => {
  for (const ds of [260, 400, 520]) {
    const g = computeTonearmGeometry(ds)
    // 顺时针旋转 playAngleDeg 后，杆末端相对转轴位移 = (-L*sinθ, L*cosθ)
    const rad = (g.playAngleDeg * Math.PI) / 180
    const tipX = g.pivotX - g.armLength * Math.sin(rad)
    const tipY = g.pivotY + g.armLength * Math.cos(rad)
    const distFromCenter = Math.hypot(tipX - ds / 2, tipY - ds / 2)
    ok(distFromCenter > ds * 0.33 && distFromCenter < ds * 0.48, `ds=${ds} 唱头应落在纹槽带（0.33~0.48 ds），实际 ${distFromCenter.toFixed(1)}`)
    // 暂停角度退 22° 后更远离盘面
    const prad = (g.pauseAngleDeg * Math.PI) / 180
    const pTipX = g.pivotX - g.armLength * Math.sin(prad)
    const pTipY = g.pivotY + g.armLength * Math.cos(prad)
    ok(Math.hypot(pTipX - ds / 2, pTipY - ds / 2) > distFromCenter, '暂停抬臂后离盘面更远')
  }
})
