/**
 * 播放页版式纯数学（方案 D：流光黑胶 + 左下歌名歌词 + 底部常驻毛玻璃控制坞，有单测）。
 *
 * 同时支持两种屏幕形态：
 * - 竖屏 / 窄屏（height >= width，如博越 L 13.2 寸 1440×1920，逻辑宽 ~900dp）：
 *   上方居中大黑胶（含唱片、内嵌封面标签、唱臂），下方左对齐歌名与 3 行歌词，底部全宽常驻控制坞；
 * - 横屏（宽电视/盒子，width > height）：左侧黑胶舞台 + 右侧大字歌词 + 底部常驻控制坞，
 *   控制坞与上一曲/下一曲/暂停按钮默认始终可见，不再进入页面一片空白。
 *
 * 度量由 getTVLayoutMetrics 在外层计算注入，本模块不依赖 react-native。
 */

export interface PlayerLayoutMetrics {
  scale: number
}

export interface PlayerLayout {
  isPortrait: boolean
  padX: number
  topBarHeight: number
  discSize: number
  discLabelSize: number
  albumColumn: { left: number, top: number, width: number }
  coverStage: { width: number, height: number }
  songIdentityTop: number
  songIdentityHeight: number
  songIdentity: { marginTop: number, width: number }
  songTitle: { fontSize: number, lineHeight: number }
  metaRow: { marginTop: number, maxWidth: number }
  songMeta: { fontSize: number, lineHeight: number }
  sourceMeta: { fontSize: number, lineHeight: number }
  lyricColumn: { left: number, width: number, top: number, height: number }
  lyricContent: { paddingRight: number }
  lyricTextActive: { fontSize: number, lineHeight: number }
  lyricTextNear: { fontSize: number, lineHeight: number }
  lyricTextFar: { fontSize: number, lineHeight: number }
  translation: { fontSize: number }
  dockOverlay: { left: number, right: number, bottom: number }
  controlSmall: number
  controlPrimary: number
  backdropBlur: number
  backdropInsetX: number
  backdropInsetY: number
  edgeInset: number
}

export const buildPlayerLayout = (screenWidth: number, screenHeight: number, metrics: PlayerLayoutMetrics): PlayerLayout => {
  const w = Math.max(320, screenWidth)
  const h = Math.max(320, screenHeight)
  const isPortrait = h >= w

  if (isPortrait) {
    // 竖屏基准宽度 900dp（博越 L 逻辑宽 ~900，其他窄屏车机按比例缩放）
    const scale = Math.max(0.62, Math.min(w / 900, metrics.scale * (1.16 / 1.2)))
    const s = (v: number) => Math.round(v * scale)
    const padX = Math.max(20, s(44))
    const dockH = s(312)
    const bottomGap = s(32)
    const dockTop = h - dockH - bottomGap
    // 歌名 + 歌手行高（先算，供黑胶与歌词区共用）
    const titleLineH = Math.max(34, s(48))
    const metaH = Math.max(24, s(30))
    const identityBlockH = titleLineH + s(8) + metaH

    // 歌词区按 5 行（当前行 ±2）预留：行高/间距与 Player 的 splitLyricStageMetrics 一致
    const translationFontSize = Math.max(16, s(20))
    const lyricNeededH = Math.max(34, s(52)) + 8 * 2
      + (Math.max(28, s(38)) + 5 * 2) * 2
      + (Math.max(24, s(34)) + 5 * 2) * 2
      + Math.round(translationFontSize * 1.38) + 6

    // 黑胶尺寸自适应竖向空间：留足歌名 + 5 行歌词 + 控制台高度
    const albumTop = Math.max(s(92), Math.min(s(112), Math.round(dockTop * 0.12)))
    const discLimitByLyric = dockTop - albumTop - s(24) - identityBlockH - s(20) - s(20) - lyricNeededH
    const maxDiscForHeight = Math.max(s(300), Math.min(w - padX * 2 - s(120), discLimitByLyric))
    const discSize = Math.min(w - padX * 2 - s(72), s(560), maxDiscForHeight)
    const albumLeft = Math.round((w - discSize) / 2)

    const identityTop = albumTop + discSize + s(24)
    const lyricTop = identityTop + identityBlockH + s(20)
    const lyricHeight = Math.max(s(120), dockTop - lyricTop - s(20))

    return {
      isPortrait: true,
      padX,
      topBarHeight: s(86),
      discSize,
      discLabelSize: Math.round(discSize * 0.6),
      albumColumn: { left: albumLeft, top: albumTop, width: discSize },
      coverStage: { width: discSize, height: discSize },
      songIdentityTop: identityTop,
      songIdentityHeight: identityBlockH,
      songIdentity: { marginTop: s(12), width: w - padX * 2 },
      songTitle: { fontSize: Math.max(28, s(40)), lineHeight: Math.max(34, s(48)) },
      metaRow: { marginTop: s(8), maxWidth: w - padX * 2 },
      songMeta: { fontSize: Math.max(18, s(24)), lineHeight: Math.max(24, s(30)) },
      sourceMeta: { fontSize: Math.max(16, s(20)), lineHeight: Math.max(22, s(26)) },
      lyricColumn: { left: padX, width: w - padX * 2, top: lyricTop, height: lyricHeight },
      lyricContent: { paddingRight: s(8) },
      lyricTextActive: { fontSize: Math.max(26, s(40)), lineHeight: Math.max(34, s(52)) },
      lyricTextNear: { fontSize: Math.max(20, s(28)), lineHeight: Math.max(28, s(38)) },
      lyricTextFar: { fontSize: Math.max(18, s(24)), lineHeight: Math.max(24, s(34)) },
      translation: { fontSize: translationFontSize },
      dockOverlay: { left: padX, right: padX, bottom: bottomGap },
      controlSmall: Math.max(50, s(70)),
      controlPrimary: Math.max(72, s(100)),
      backdropBlur: 34,
      backdropInsetX: s(160),
      backdropInsetY: s(130),
      edgeInset: 0,
    }
  }

  // 横屏电视：左黑胶（大封面内嵌唱盘） + 右歌词 + 底部常驻全宽控制坞
  const scale = Math.max(0.82, Math.min(w / 1280, h / 720, metrics.scale * (1.2 / 1.2)))
  const s = (v: number) => Math.round(v * scale)
  const padX = Math.max(24, s(64))
  const dockH = s(176)
  const bottomGap = s(28)
  const dockTop = h - dockH - bottomGap
  const discSize = Math.max(s(260), Math.min(s(420), dockTop - s(104) - s(132)))
  const albumLeft = Math.round(w * 0.11)
  const albumTop = Math.max(s(84), Math.round((dockTop - discSize - s(118)) / 2) + s(44))
  const identityTopL = albumTop + discSize + s(18)
  const identityBlockH_L = s(32) + s(6) + s(24)
  const lyricLeft = Math.max(albumLeft + discSize + s(64), Math.round(w * 0.46))

  return {
    isPortrait: false,
    padX,
    topBarHeight: s(84),
    discSize,
    discLabelSize: Math.round(discSize * 0.6),
    albumColumn: { left: albumLeft, top: albumTop, width: discSize },
    coverStage: { width: discSize, height: discSize },
    songIdentityTop: identityTopL,
    songIdentityHeight: identityBlockH_L,
    songIdentity: { marginTop: s(10), width: discSize },
    songTitle: { fontSize: Math.max(18, s(24)), lineHeight: Math.max(24, s(32)) },
    metaRow: { marginTop: s(6), maxWidth: discSize },
    songMeta: { fontSize: Math.max(13, s(18)), lineHeight: Math.max(18, s(24)) },
    sourceMeta: { fontSize: Math.max(12, s(15)), lineHeight: Math.max(16, s(20)) },
    lyricColumn: {
      left: lyricLeft,
      width: Math.max(s(200), w - lyricLeft - padX),
      top: albumTop - s(10),
      height: discSize + s(108),
    },
    lyricContent: { paddingRight: s(12) },
    lyricTextActive: { fontSize: Math.max(28, s(40)), lineHeight: Math.max(36, s(52)) },
    lyricTextNear: { fontSize: Math.max(20, s(28)), lineHeight: Math.max(26, s(38)) },
    lyricTextFar: { fontSize: Math.max(17, s(22)), lineHeight: Math.max(24, s(32)) },
    translation: { fontSize: Math.max(14, s(18)) },
    dockOverlay: { left: padX, right: padX, bottom: bottomGap },
    controlSmall: Math.max(44, s(58)),
    controlPrimary: Math.max(58, s(78)),
    backdropBlur: 34,
    backdropInsetX: s(160),
    backdropInsetY: s(130),
    edgeInset: Math.max(0, Math.round((w - 1280 * scale) / 2)),
  }
}
