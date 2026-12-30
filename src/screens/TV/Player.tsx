import { memo, useCallback, useEffect, useMemo, useRef, useState, type PropsWithChildren } from 'react'
import { Animated, Easing, ImageBackground, Pressable, useWindowDimensions, View, findNodeHandle, type ImageStyle, type LayoutChangeEvent, type TextStyle, type ViewStyle } from 'react-native'
import Image, { defaultHeaders } from '@/components/common/Image'
import { optimizeTVCoverUrl } from '@/utils/tvImageUrl'
import TVAppleScaffold from '@/components/TV/TVAppleScaffold'
import TVText from '@/components/TV/TVText'
import TVRoundControl from '@/components/TV/TVRoundControl'
import Focusable from '@/components/TV/Focusable'
import TVNowPlayingDock from '@/components/TV/TVNowPlayingDock'
import TVFadeOverlay from '@/components/TV/TVFadeOverlay'
import TVTouchBackButton from '@/components/TV/TVTouchBackButton'
import TVAuroraBackdrop from '@/components/TV/TVAuroraBackdrop'
import TVVinylDisc from '@/components/TV/TVVinylDisc'
import TVVinylTonearm from '@/components/TV/TVVinylTonearm'
import TVLyricStage, { type TVLyricStageMetrics } from '@/components/TV/TVLyricStage'
import TVPlaybackStatusPill from '@/components/TV/TVPlaybackStatusPill'
import TVPlayerQueueDrawer from '@/components/TV/TVPlayerQueueDrawer'
import TVDialog, { showTVDialog } from '@/components/TV/TVDialog'
import { showTVToast } from '@/components/TV/TVToast'
import { focusTVTargetByRef } from '@/components/TV/tvFocusManager'
import { useNavigationComponentDidDisappear } from '@/navigation/hooks'
import { getTVLayoutMetrics, tvColors, tvFont, tvSize, tvTokens } from '@/theme/tv'
import { useTVSmoothMode, useTVTheme } from '@/theme/tvTheme'
import { pop } from '@/navigation'
import { useIsPlay, usePlayMusicInfo, usePlayerMusicInfo, useProgress } from '@/store/player/hook'
import { useMyList } from '@/store/list/hook'
import listState from '@/store/list/state'
import { useStatus, useUserApiList } from '@/store/userApi/hook'
import { playList, playNext, playPrev, togglePlay } from '@/core/player/player'
import { addListMusics, getListMusics, removeListMusics } from '@/core/list'
import { getPlayQuality } from '@/core/music/utils'
import { useTVPlayedQuality } from '@/core/tvPlaybackMeta'
import { useTVLyricStatus } from '@/core/tvLyricStatus'
import { useSettingValue } from '@/store/setting/hook'
import { updateSetting } from '@/core/common'
import { useTVFocusRef } from '@/components/TV/useTVFocusRef'
import { useTVNavigationBack } from '@/utils/hooks/useTVNavigationBack'
import { getDominantColor } from '@/utils/nativeModules/utils'
import { useLrcPlay, useLrcSet } from '@/plugins/lyric'
import { LIST_IDS, MUSIC_TOGGLE_MODE, MUSIC_TOGGLE_MODE_LIST } from '@/config/constant'
import { tvText } from './labels'
import { getPlayModeName, normalizeMusicInfo } from './utils'
import { resolvePlayerSourceLabel } from './tvPreferences'
import { getFullscreenLyricMetrics, resolveTVFullscreenLyricSize, stepTVFullscreenLyricSize } from './fullscreenLyricScale'
import { inferLocalFileQuality, resolveTVQualityBadge } from './tvPlaybackMetaLogic'
import { isDisplayLyric } from './lyricFilter'
import { buildLyricWindow } from './playerLyrics'
import { resolveTVFallbackLyricText } from './playerLyricStyle'
import { buildAuroraPalette } from './playerAurora'
import { parseLxLyric, resolveLineWordTokens, type ParsedWordLine } from './playerWordLyrics'
import { buildPlayerLayout } from './playerLayout'
import { usePlayerControlDeck } from './usePlayerControlDeck'
import { useTVFetchedMusicList } from './useTVFetchedMusicList'
import { useTVQueueDialogActions } from './useTVQueueDialogActions'
import { registerTVPlayerScope, unregisterTVPlayerScope } from './tvTabShell'

type FocusNodeLike = { focus?: () => void } | null
const findNodeHandleSafe = (node: FocusNodeLike): number | undefined => {
  if (!node) return undefined
  const h = findNodeHandle(node as never)
  return typeof h === 'number' ? h : undefined
}

const getPlayModeIconName = (mode?: LX.AppSetting['player.togglePlayMethod']) => {
  switch (mode) {
    case MUSIC_TOGGLE_MODE.random:
      return 'list-random'
    case MUSIC_TOGGLE_MODE.list:
      return 'list-order'
    case MUSIC_TOGGLE_MODE.singleLoop:
      return 'single-loop'
    case MUSIC_TOGGLE_MODE.none:
      return 'single'
    case MUSIC_TOGGLE_MODE.listLoop:
    default:
      return 'list-loop'
  }
}

/** 独立订阅播放进度的极简环境进度条：每秒仅重绘这 2 个 View，scaleX 跳过 Yoga 布局 */
const TVPlayerAmbientProgress = memo(({ isLight }: { isLight: boolean }) => {
  const progress = useProgress(true)
  const [trackWidth, setTrackWidth] = useState(0)
  const ratio = Math.max(0, Math.min(progress.progress, 1))
  const handleLayout = useCallback((e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width
    if (w > 0) setTrackWidth(prev => (Math.abs(prev - w) > 0.5 ? w : prev))
  }, [])
  return (
    <View pointerEvents="none" onLayout={handleLayout} style={[styles.ambientProgressTrack, isLight ? styles.ambientProgressTrackLight : null]}>
      {trackWidth > 0 ? (
        <View
          style={[
            styles.ambientProgressFill,
            isLight ? styles.ambientProgressFillLight : null,
            {
              width: trackWidth,
              transform: [{ translateX: -trackWidth * (1 - ratio) * 0.5 }, { scaleX: ratio }],
            },
          ]}
        />
      ) : null}
    </View>
  )
})

/** 独立订阅播放进度的底栏包装器：时间/进度条每秒刷新时 children 引用不变，6 颗控制按钮零重渲染 */
const TVPlayerLiveDock = memo(({
  light,
  style,
  controlsStyle,
  layout,
  children,
}: PropsWithChildren<{
  light: boolean
  style?: ViewStyle | ViewStyle[]
  controlsStyle?: ViewStyle | ViewStyle[]
  layout?: 'overlay' | 'inline'
}>) => {
  const progress = useProgress(true)
  const progressPercent = Math.max(0, Math.min(progress.progress * 100, 100))
  return (
    <TVNowPlayingDock
      progressPercent={progressPercent}
      now={progress.nowPlayTimeStr || '00:00'}
      total={progress.maxPlayTimeStr || '00:00'}
      light={light}
      style={style}
      controlsStyle={controlsStyle}
      layout={layout}
    >
      {children}
    </TVNowPlayingDock>
  )
})


/** 独立订阅歌词行与歌词加载状态的叶子舞台：切句（约 2~4s/次）时不再重渲染整棵 TVPlayer 根组件与底栏 */
const TVPlayerLiveLyricStage = memo(({
  mode,
  trackId,
  parsedWordLines,
  windowNeighbors = 2,
  isSmoothMode,
  isPlay,
  playbackRate,
  isLight,
  glowColor,
  metrics,
}: {
  mode: 'split' | 'fullscreen'
  trackId: string
  parsedWordLines: ParsedWordLine[]
  windowNeighbors?: number
  isSmoothMode: boolean
  isPlay: boolean
  playbackRate: number
  isLight: boolean
  glowColor: string
  metrics: TVLyricStageMetrics
}) => {
  const lyricPlay = useLrcPlay()
  const lyricLines = useLrcSet()
  const lyricStatus = useTVLyricStatus(trackId)
  const activeLyricIndex = lyricPlay.line >= 0 && lyricPlay.line < lyricLines.length ? lyricPlay.line : -1
  const fallbackLyric = useMemo(() => resolveTVFallbackLyricText({
    hasTrack: Boolean(trackId),
    activeLineText: lyricPlay.text,
    hasDisplayableActiveLine: isDisplayLyric(lyricPlay.text),
    lyricStatus,
    hasLoadedLyricLines: lyricLines.length > 0,
    chooseSongFirstText: tvText.chooseSongFirst,
  }), [lyricLines.length, lyricPlay.text, lyricStatus, trackId])
  const rows = useMemo(
    () => buildLyricWindow(lyricLines, activeLyricIndex, fallbackLyric, windowNeighbors),
    [activeLyricIndex, fallbackLyric, lyricLines, windowNeighbors],
  )
  const activeWordTokens = useMemo(() => {
    if (isSmoothMode) return []
    const activeRow = rows.find(row => row.active) ?? null
    if (!activeRow || activeRow.key === 'fallback' || typeof activeRow.timeMs !== 'number') {
      return []
    }
    return resolveLineWordTokens({
      parsedWordLines,
      lineTimeMs: activeRow.timeMs,
      nextLineTimeMs: activeRow.nextTimeMs,
      text: activeRow.text,
    }).tokens
  }, [isSmoothMode, parsedWordLines, rows])

  return (
    <TVLyricStage
      mode={mode}
      trackId={trackId}
      rows={rows}
      activeWordTokens={activeWordTokens}
      enableKaraoke={!isSmoothMode}
      smoothMode={isSmoothMode}
      isPlay={isPlay}
      playbackRate={playbackRate}
      isLight={isLight}
      glowColor={glowColor}
      metrics={metrics}
    />
  )
})

/** 仅在队列抽屉打开时挂载的叶子包装：抽屉关闭时 TVPlayer 根节点零队列/歌单列表订阅 */
const TVPlayerLiveQueueDrawer = memo(({
  componentId,
  currentMusicId,
  playModeLabel,
  onManageItem,
  onOpenSonglistPicker,
  onOpenClearQueueConfirm,
  onClose,
}: {
  componentId: string
  currentMusicId?: string | null
  playModeLabel: string
  onManageItem: (item: LX.Music.MusicInfo) => void
  onOpenSonglistPicker: (items: LX.Music.MusicInfo[], title: string) => Promise<void>
  onOpenClearQueueConfirm: (count: number) => void
  onClose: () => void
}) => {
  const queueList = useTVFetchedMusicList()
  const myLists = useMyList()
  const queueSourceName = useMemo(
    () => myLists.find(l => l.id === listState.tempListMeta.id)?.name ?? null,
    [myLists],
  )
  const handlePlayQueueIndex = useCallback((index: number) => {
    if (!queueList[index]) return
    void playList(LIST_IDS.TEMP, index)
  }, [queueList])
  const handleSaveAllQueue = useCallback(() => {
    void onOpenSonglistPicker(queueList, `播放列表全部 ${queueList.length} 首`)
  }, [onOpenSonglistPicker, queueList])
  const handleClearAllQueue = useCallback(() => {
    onOpenClearQueueConfirm(queueList.length)
  }, [onOpenClearQueueConfirm, queueList.length])

  return (
    <TVPlayerQueueDrawer
      visible
      componentId={componentId}
      queue={queueList}
      currentMusicId={currentMusicId}
      playModeLabel={playModeLabel}
      queueSourceName={queueSourceName}
      onPlayIndex={handlePlayQueueIndex}
      onManageItem={onManageItem}
      onSaveAll={handleSaveAllQueue}
      onClearAll={handleClearAllQueue}
      onClose={onClose}
    />
  )
})


function TVPlayer({ componentId }: { componentId: string }) {
  const musicInfo = usePlayerMusicInfo()
  const playMusicInfo = usePlayMusicInfo()
  const isPlay = useIsPlay()
  const apiSource = useSettingValue('common.apiSource')
  const playMode = useSettingValue('player.togglePlayMethod')
  const playQualitySetting = useSettingValue('player.playQuality')
  const playbackRate = useSettingValue('player.playbackRate') || 1
  const palette = useTVTheme()
  const isLightTheme = palette.isLight
  const isSmoothMode = useTVSmoothMode()
  const showPlayerSource = useSettingValue('tv.showPlayerSource')
  const showTouchBackButton = !!useSettingValue('tv.showTouchBackButton')
  const fullscreenLyricSize = resolveTVFullscreenLyricSize(useSettingValue('tv.fullscreenLyricSize'))
  const fsLyricMetrics = useMemo(
    () => getFullscreenLyricMetrics(fullscreenLyricSize, tvSize),
    [fullscreenLyricSize],
  )
  const handleStepFullscreenLyricSize = useCallback((delta: -1 | 1) => {
    const next = stepTVFullscreenLyricSize(fullscreenLyricSize, delta)
    if (next.changed) {
      updateSetting({ 'tv.fullscreenLyricSize': next.size })
      showTVToast(`全屏歌词字号：${next.label} (${next.index + 1}/${next.total})`)
    }
  }, [fullscreenLyricSize])
  const userApiList = useUserApiList()
  const apiStatus = useStatus()
  const [queueDrawerOpen, setQueueDrawerOpen] = useState(false)
  const [lovedIds, setLovedIds] = useState<Set<string>>(() => new Set())
  const loveBusyRef = useRef(false)
  const {
    localDialog,
    dismissLocalDialog,
    handleDismissDialog,
    openSonglistPicker,
    openTrackActionMenu,
    openClearQueueConfirm,
  } = useTVQueueDialogActions(componentId)
  const prevFocus = useTVFocusRef()
  const playFocus = useTVFocusRef()
  const nextFocus = useTVFocusRef()
  const modeFocus = useTVFocusRef()
  const loveFocus = useTVFocusRef()
  const queueFocus = useTVFocusRef()
  const lyricFocus = useTVFocusRef()

  // 同步「我的收藏」歌曲 ID 集合，支撑播放页一键红心状态与实时联动
  useEffect(() => {
    let alive = true
    const syncLove = async() => {
      try {
        const musics = await getListMusics(LIST_IDS.LOVE)
        if (alive) setLovedIds(new Set(musics.map(m => m.id)))
      } catch { /* ignore */ }
    }
    void syncLove()
    const onUpdate = (ids: string[]) => {
      if (Array.isArray(ids) && ids.includes(LIST_IDS.LOVE)) void syncLove()
    }
    global.app_event.on('myListMusicUpdate', onUpdate)
    return () => {
      alive = false
      global.app_event.off('myListMusicUpdate', onUpdate)
    }
  }, [])

  const currentTrackObj = useMemo(() => {
    const raw = playMusicInfo.musicInfo
    if (!raw) return null
    return ('progress' in raw ? raw.metadata.musicInfo : raw)
  }, [playMusicInfo.musicInfo])
  const isCurrentLoved = Boolean(musicInfo.id && lovedIds.has(musicInfo.id))

  // 实际播放音质徽标（Hi-Res / SQ / HQ / 128K / 本地）：优先反映真实拉取成功的音质，
  // 未落盘前按歌曲声明与音源能力推断（依赖 apiStatus.status 确保音源就绪后立即刷新）
  const playedQuality = useTVPlayedQuality(musicInfo.id)
  const qualityBadge = useMemo(() => {
    if (!musicInfo.id) return null
    let fallbackQuality: string | null = null
    if (currentTrackObj) {
      if (currentTrackObj.source === 'local') {
        fallbackQuality = inferLocalFileQuality(currentTrackObj.meta?.filePath)
      } else {
        try {
          // 依赖 apiSource 与 apiStatus.status：音源切换或初始化完成后 global.lx.qualityList 才会就绪
          fallbackQuality = (apiSource || apiStatus.status)
            ? getPlayQuality(playQualitySetting, currentTrackObj)
            : playQualitySetting
        } catch {
          fallbackQuality = playQualitySetting
        }
      }
    } else {
      fallbackQuality = playQualitySetting
    }
    return resolveTVQualityBadge(playedQuality, fallbackQuality)
  }, [apiSource, apiStatus.status, currentTrackObj, musicInfo.id, playQualitySetting, playedQuality])
  const qualityBadgeVisual = useMemo(() => {
    if (!qualityBadge) return null
    switch (qualityBadge.tone) {
      case 'gold':
        return {
          box: isLightTheme ? styles.qualityGoldLight : styles.qualityGoldDark,
          text: isLightTheme ? '#B45309' : '#FFD97D',
        }
      case 'blue':
        return {
          box: isLightTheme ? styles.qualityBlueLight : styles.qualityBlueDark,
          text: isLightTheme ? '#0062D6' : '#93C9FF',
        }
      case 'cyan':
        return {
          box: isLightTheme ? styles.qualityCyanLight : styles.qualityCyanDark,
          text: isLightTheme ? '#047857' : '#6EE7B7',
        }
      case 'neutral':
      default:
        return {
          box: isLightTheme ? styles.qualityNeutralLight : styles.qualityNeutralDark,
          text: isLightTheme ? '#334155' : 'rgba(247,248,251,0.88)',
        }
    }
  }, [isLightTheme, qualityBadge])
  // 控制舱（v1.9.25 收口重构）：控制栏显隐/焦点计数/按键路由/直控门控/返回键拦截/
  // 切歌锁存/全屏歌词/内容再平衡全部收拢在 usePlayerControlDeck，本组件只做视图组合。
  // 按键语义总表见 usePlayerControlDeck.ts 头部注释
  const {
    controlsVisible: showControls,
    hideKey,
    revealControls,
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
  } = usePlayerControlDeck({
    componentId,
    canPlay: !!musicInfo.id,
    isPlay,
    musicId: musicInfo.id,
    playFocus,
    isFullscreenLyricAtMax: fsLyricMetrics.tierIndex >= fsLyricMetrics.tierCount - 1,
    onTogglePlay: () => { if (musicInfo.id) togglePlay() },
    onPrev: () => { void playPrev() },
    onNext: () => { void playNext() },
    onStepFullscreenLyricSize: handleStepFullscreenLyricSize,
  })
  // 专辑主色动态流光背景（借鉴 Coda / Apple Music）：换歌时从降采样小图取主色并派生氛围光晕
  const [dominant, setDominant] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    setDominant(null)
    if (!musicInfo.pic) return
    const thumbUrl = optimizeTVCoverUrl(musicInfo.pic, 180) ?? musicInfo.pic
    void getDominantColor(thumbUrl).then(color => {
      if (alive && color) setDominant(color)
    }).catch(() => { })
    return () => { alive = false }
  }, [musicInfo.pic])
  const auroraPalette = useMemo(
    () => buildAuroraPalette(dominant, isLightTheme),
    [dominant, isLightTheme],
  )
  // 预解析当前曲目的逐字歌词（仅标准流光模式开启；流畅模式跳过逐字解析以节省低端 TV CPU）
  const parsedWordLines = useMemo(
    () => (isSmoothMode ? [] : parseLxLyric(musicInfo.lxlrc)),
    [isSmoothMode, musicInfo.lxlrc],
  )
  const backdropSource = useMemo(() => {
    if (isSmoothMode || !musicInfo.pic) return null
    const uri = optimizeTVCoverUrl(musicInfo.pic, 180) ?? musicInfo.pic
    return { uri, headers: defaultHeaders }
  }, [isSmoothMode, musicInfo.pic])
  const coverFallback = useMemo(
    () => <TVText variant="pageTitle" color={isLightTheme ? '#111827' : '#E2E8F0'}>♪</TVText>,
    [isLightTheme],
  )
  // 方案 D 常驻控制栏方向键：焦点在歌词/背景时按上下聚焦暂停键；按左右直控切歌（由控制舱处理）
  const [selfHandleTick, setSelfHandleTick] = useState(0)
  useEffect(() => { setSelfHandleTick(t => t + 1) }, [showControls, hideKey, fullscreenLyrics])
  void selfHandleTick
  const lyricSelfHandle = lyricFocus.getNodeHandle() ?? undefined
  // playerState.musicInfo 不带 .source，必须从 playMusicInfo.musicInfo 取真实歌曲来源（KW/KG/TX/WY/MG/local）
  const musicSource = normalizeMusicInfo(playMusicInfo.musicInfo).source ?? null
  const sourceName = useMemo(
    () => resolvePlayerSourceLabel({ apiSource, musicSource, userApis: userApiList }),
    [apiSource, musicSource, userApiList],
  )
  const { width: screenWidth, height: screenHeight } = useWindowDimensions()

  const appleLayout = useMemo(
    () => buildPlayerLayout(screenWidth, screenHeight, getTVLayoutMetrics(screenWidth, screenHeight)),
    [screenHeight, screenWidth],
  )

  useTVNavigationBack(componentId)
  useTVNavigationBack(componentId)
  useEffect(() => {
    registerTVPlayerScope(componentId)
    return () => { unregisterTVPlayerScope(componentId) }
  }, [componentId])

  // 歌词区铺满：按歌词区实际高度算行数（放得下 5 行取 ±2，否则 ±1）与行上下间距，让行均匀分布到控制坞上方
  const splitLyricRowLayout = useMemo(() => {
    const h = appleLayout.lyricColumn.height
    const activeLH = appleLayout.lyricTextActive.lineHeight
    const nearLH = appleLayout.lyricTextNear.lineHeight
    const farLH = appleLayout.lyricTextFar.lineHeight
    const transLH = Math.round(appleLayout.translation.fontSize * 1.38)
    const transGap = 6
    const fixed5 = activeLH + nearLH * 2 + farLH * 2 + transLH + transGap
    const neighbors = h >= fixed5 ? 2 : 1
    const rowCount = neighbors * 2 + 1
    const fixed = neighbors === 2 ? fixed5 : activeLH + nearLH * 2 + transLH + transGap
    const margin = Math.max(2, Math.min(48, Math.floor((h - fixed) / (rowCount * 2))))
    return { neighbors, rowMarginV: margin }
  }, [appleLayout])

  const splitLyricStageMetrics = useMemo<TVLyricStageMetrics>(() => ({
    activeFontSize: appleLayout.lyricTextActive.fontSize,
    activeLineHeight: appleLayout.lyricTextActive.lineHeight,
    nearFontSize: appleLayout.lyricTextNear.fontSize,
    nearLineHeight: appleLayout.lyricTextNear.lineHeight,
    farFontSize: appleLayout.lyricTextFar.fontSize,
    farLineHeight: appleLayout.lyricTextFar.lineHeight,
    translationFontSize: appleLayout.translation.fontSize,
    translationLineHeight: Math.round(appleLayout.translation.fontSize * 1.38),
    activeRowMarginV: splitLyricRowLayout.rowMarginV,
    inactiveRowMarginV: splitLyricRowLayout.rowMarginV,
    paddingRight: appleLayout.lyricContent.paddingRight,
    translationMarginTop: 6,
  }), [appleLayout, splitLyricRowLayout])

  const fsLyricStageMetrics = useMemo<TVLyricStageMetrics>(() => ({
    activeFontSize: fsLyricMetrics.activeFontSize,
    activeLineHeight: fsLyricMetrics.activeLineHeight,
    nearFontSize: fsLyricMetrics.dimFontSize,
    nearLineHeight: fsLyricMetrics.dimLineHeight,
    farFontSize: Math.round(fsLyricMetrics.dimFontSize * 0.88),
    farLineHeight: Math.round(fsLyricMetrics.dimLineHeight * 0.88),
    translationFontSize: fsLyricMetrics.translationFontSize,
    translationLineHeight: fsLyricMetrics.translationLineHeight,
    rowGap: fsLyricMetrics.rowGap,
    paddingVertical: tvSize(44),
    translationMarginTop: tvSize(10),
  }), [fsLyricMetrics])

  const handleTogglePlay = useCallback(() => {
    if (!musicInfo.id) return
    revealControls()
    togglePlay()
  }, [musicInfo.id, revealControls])

  const togglePlayMode = useCallback(() => {
    revealControls()
    let index = MUSIC_TOGGLE_MODE_LIST.indexOf(playMode)
    if (++index >= MUSIC_TOGGLE_MODE_LIST.length) index = 0
    const nextMode = MUSIC_TOGGLE_MODE_LIST[index]
    updateSetting({ 'player.togglePlayMethod': nextMode })
    showTVToast(`播放模式：${getPlayModeName(nextMode)}`)
  }, [playMode, revealControls])

  const handleToggleCurrentLove = useCallback(async() => {
    revealControls()
    if (!currentTrackObj || !musicInfo.id || loveBusyRef.current) return
    loveBusyRef.current = true
    const wasLoved = lovedIds.has(musicInfo.id)
    try {
      if (wasLoved) {
        await removeListMusics(LIST_IDS.LOVE, [currentTrackObj.id])
        showTVToast('已取消收藏')
      } else {
        await addListMusics(LIST_IDS.LOVE, [currentTrackObj], 'top')
        showTVToast('已收藏到「我的收藏」', { tone: 'love' })
      }
    } catch {
      showTVToast(wasLoved ? '取消收藏失败' : '收藏失败', { tone: 'warn' })
    } finally {
      loveBusyRef.current = false
    }
  }, [currentTrackObj, lovedIds, musicInfo.id, revealControls])

  // 全屏歌词底部操作提示：8 秒无操作后原生淡出，保持纯粹观感并防止 OLED 大屏烧屏
  const fsHintOpacity = useRef(new Animated.Value(1)).current
  useEffect(() => {
    if (!fullscreenLyrics || fsToolbarVisible) {
      fsHintOpacity.setValue(1)
      return
    }
    fsHintOpacity.setValue(1)
    const timer = setTimeout(() => {
      Animated.timing(fsHintOpacity, {
        toValue: 0,
        duration: 650,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }).start()
    }, 8000)
    return () => { clearTimeout(timer) }
  }, [fsHintOpacity, fsToolbarVisible, fullscreenLyrics, musicInfo.id])

  const handleOpenQueueDrawer = useCallback(() => {
    revealControls()
    setQueueDrawerOpen(true)
  }, [revealControls])

  const handleCloseQueueDrawer = useCallback(() => {
    setQueueDrawerOpen(false)
    requestAnimationFrame(() => {
      if (queueFocus.ref.current) void focusTVTargetByRef(queueFocus.ref.current)
    })
  }, [queueFocus.ref])

  const handleManageQueueItem = useCallback((item: LX.Music.MusicInfo) => {
    openTrackActionMenu(item, '播放页列表', () => { setQueueDrawerOpen(false) })
  }, [openTrackActionMenu])

  // 播放页被压栈（例如从抽屉长按跳转歌手页）时自动收起抽屉与二级弹窗，释放 setTVDialogActive 锁
  useNavigationComponentDidDisappear(componentId, useCallback(() => {
    setQueueDrawerOpen(false)
    dismissLocalDialog()
  }, [dismissLocalDialog]))

  const handleTouchBack = useCallback(() => {
    if (queueDrawerOpen) {
      handleCloseQueueDrawer()
      return
    }
    if (fullscreenLyrics) {
      if (fsToolbarVisible) {
        hideFsToolbar()
        return
      }
      setFullscreenLyrics(false)
      return
    }
    void pop(componentId)
  }, [componentId, fsToolbarVisible, fullscreenLyrics, handleCloseQueueDrawer, hideFsToolbar, queueDrawerOpen, setFullscreenLyrics])

  const handleFsBackdropPress = useCallback(() => {
    if (fsToolbarVisible) {
      hideFsToolbar()
      return
    }
    setFullscreenLyrics(false)
  }, [fsToolbarVisible, hideFsToolbar, setFullscreenLyrics])

  const handleFsToolbarStepPress = useCallback((delta: -1 | 1) => {
    openFsToolbar(delta < 0 ? 0 : 1)
    handleStepFullscreenLyricSize(delta)
  }, [handleStepFullscreenLyricSize, openFsToolbar])

  const handlePrevPress = useCallback(() => {
    revealControls()
    void playPrev()
  }, [revealControls])

  const handleNextPress = useCallback(() => {
    revealControls()
    void playNext()
  }, [revealControls])

  const topQueueFocusRef = useRef<FocusNodeLike>(null)
  const qualityBtnFocusRef = useRef<FocusNodeLike>(null)
  const footerFsLyricFocus = useTVFocusRef()

  const topQueueSelfHandle = (topQueueFocusRef.current ? findNodeHandleSafe(topQueueFocusRef.current) : undefined)
  const queueSelfHandleFinal = queueFocus.getNodeHandle() ?? undefined
  const qualityBtnHandle = (qualityBtnFocusRef.current ? findNodeHandleSafe(qualityBtnFocusRef.current) : undefined)
  const fsLyricBtnHandle = footerFsLyricFocus.getNodeHandle() ?? undefined
  void queueSelfHandleFinal

  const handleOpenFullscreenLyrics = useCallback(() => {
    setFullscreenLyrics(true)
  }, [setFullscreenLyrics])

  const handleToggleLovePress = useCallback(() => {
    void handleToggleCurrentLove()
  }, [handleToggleCurrentLove])

  const modeSelfHandle = modeFocus.getNodeHandle() ?? undefined
  const prevSelfHandle = prevFocus.getNodeHandle() ?? undefined
  const playSelfHandle = playFocus.getNodeHandle() ?? undefined
  const nextSelfHandle = nextFocus.getNodeHandle() ?? undefined
  const loveSelfHandle = loveFocus.getNodeHandle() ?? undefined
  const queueSelfHandle = queueFocus.getNodeHandle() ?? undefined

  // 音质设置弹窗（方案 D 常驻控制坞底部「音质」按钮）
  const handleOpenQualityPicker = useCallback(() => {
    const opts: Array<{ q: LX.Quality, label: string }> = [
      { q: '128k', label: '标准音质 128K' },
      { q: '320k', label: '高品音质 320K' },
      { q: 'flac', label: '无损音质 FLAC' },
      { q: 'flac24bit', label: 'Hi-Res 24bit' },
    ]
    showTVDialog({
      title: '选择目标音质',
      message: '修改后立即生效于后续播放（当前正在播放的歌曲自动降档保护，下一首或重播时应用新档位）',
      buttons: [
        ...opts.map(o => ({
          label: (playQualitySetting === o.q ? '● ' : '') + o.label,
          tone: (playQualitySetting === o.q ? 'primary' : 'dark') as 'primary' | 'dark',
          autoFocus: playQualitySetting === o.q,
          onPress: () => {
            updateSetting({ 'player.playQuality': o.q })
            showTVToast(`目标音质：${o.label}`)
          },
        })),
        { label: '取消', tone: 'dark' },
      ],
    })
  }, [playQualitySetting])

  const qualityCycleLabel = playQualitySetting === 'flac24bit' ? 'Hi-Res'
    : playQualitySetting === 'flac' ? 'FLAC 无损'
      : playQualitySetting === '320k' ? '320K 高品'
        : '128K 标准'

  const handleLyricLongPress = useCallback(() => {
    setFullscreenLyrics(true)
  }, [setFullscreenLyrics])

  const handleDialogDismiss = useCallback(() => {
    handleDismissDialog(localDialog)
  }, [handleDismissDialog, localDialog])

  const handleFsToolbarCloseExit = useCallback(() => {
    hideFsToolbar()
    setFullscreenLyrics(false)
  }, [hideFsToolbar, setFullscreenLyrics])

  const handleFsStepDown = useCallback(() => {
    handleFsToolbarStepPress(-1)
  }, [handleFsToolbarStepPress])

  const handleFsStepUp = useCallback(() => {
    handleFsToolbarStepPress(1)
  }, [handleFsToolbarStepPress])

  const handleFsTouchOpenToolbar = useCallback(() => {
    openFsToolbar()
  }, [openFsToolbar])

  return (
    <TVAppleScaffold bareBackdrop image={null} immersive themeMode={isLightTheme ? 'light' : 'dark'} contentStyle={styles.scaffoldContent}>
      {!fullscreenLyrics ? (
        <View style={[styles.playbackBackdrop, { backgroundColor: isSmoothMode ? auroraPalette.smoothBg : auroraPalette.baseBg }]}>
          {backdropSource ? (
            <ImageBackground
              source={backdropSource}
              blurRadius={Math.min(appleLayout.backdropBlur, 14)}
              resizeMode="cover"
              resizeMethod="resize"
              fadeDuration={0}
              style={[styles.backdropImage, isLightTheme ? styles.backdropImageLight : null, { left: -appleLayout.backdropInsetX, right: -appleLayout.backdropInsetX, top: -appleLayout.backdropInsetY, bottom: -appleLayout.backdropInsetY }]}
            >
              <View style={[styles.backdropImageScrim, isLightTheme ? styles.backdropImageScrimLight : null]} />
            </ImageBackground>
          ) : null}
          {!isSmoothMode ? (
            <TVAuroraBackdrop
              dominantColor={dominant}
              isLight={isLightTheme}
              isPlaying={isPlay}
              animated
              intensity="normal"
            />
          ) : null}
          {isSmoothMode ? null : isLightTheme ? (
            <View style={styles.backdropLightWash} />
          ) : (
            <>
              <View style={styles.backdropDeepWash} />
              <TVFadeOverlay height={tvSize(170)} peak={0.30} direction="down" />
              <TVFadeOverlay height={tvSize(300)} peak={0.34} direction="up" />
            </>
          )}
        </View>
      ) : null}
      <View style={styles.root}>
        {!fullscreenLyrics ? (
          <View style={styles.stageRoot}>
            {/* 顶部简洁状态栏：左侧歌单来源/返回，右侧播放列表快捷入口 */}
            <View style={[styles.topHeader, { paddingHorizontal: appleLayout.padX, top: tvTokens.pagePadY }]}>
              {showTouchBackButton ? <TVTouchBackButton componentId={componentId} light={isLightTheme} onPress={handleTouchBack} /> : null}
              <TVText variant="caption" color={isLightTheme ? 'rgba(17,24,39,0.55)' : 'rgba(255,255,255,0.62)'} style={styles.topHeaderText} numberOfLines={1}>
                {tvText.nowPlaying}
              </TVText>
              <Focusable
                ref={topQueueFocusRef.current as any}
                style={[styles.topQueueBtn, isLightTheme ? styles.topQueueBtnLight : null]}
                focusStyle={[styles.topQueueBtnFocus, isLightTheme ? styles.topQueueBtnFocusLight : null]}
                onPress={handleOpenQueueDrawer}
                onTVFocusChange={handleControlFocusChange}
                accessibilityLabel="播放列表"
                nextFocusUp={queueSelfHandle}
                nextFocusDown={playSelfHandle ?? lyricSelfHandle}
                nextFocusLeft={topQueueSelfHandle}
                nextFocusRight={topQueueSelfHandle}
              >
                {focused => (
                  <TVText variant="caption" color={focused ? palette.focusText : (isLightTheme ? '#111827' : '#ffffff')} style={styles.topQueueBtnText} allowFontScaling={false}>
                    播放列表
                  </TVText>
                )}
              </Focusable>
            </View>

            {/* 黑胶唱机舞台：黑胶 + 唱臂 */}
            <View style={[styles.albumColumn, { left: appleLayout.albumColumn.left, top: appleLayout.albumColumn.top, width: appleLayout.albumColumn.width }]}>
              <View style={[styles.coverStage, { width: appleLayout.coverStage.width, height: appleLayout.coverStage.height }]}>
                <TVVinylDisc
                  pic={musicInfo.pic}
                  size={appleLayout.discSize}
                  labelSize={appleLayout.discLabelSize}
                  isPlaying={isPlay}
                  smoothMode={isSmoothMode}
                  accentColor={dominant ?? undefined}
                  isLight={isLightTheme}
                />
                {!isSmoothMode && musicInfo.pic ? (
                  <TVVinylTonearm discSize={appleLayout.discSize} isPlaying={isPlay} />
                ) : null}
              </View>
            </View>

            {/* 歌名、歌手、音质徽标与音源信息 */}
            <View
              style={[
                styles.songIdentity,
                appleLayout.isPortrait
                  ? { left: appleLayout.padX, right: appleLayout.padX, top: appleLayout.songIdentityTop, width: undefined }
                  : { position: 'absolute', left: appleLayout.albumColumn.left, top: appleLayout.albumColumn.top + appleLayout.discSize + 18, width: appleLayout.albumColumn.width },
              ]}
            >
              <TVText
                variant="pageTitle"
                style={[styles.songTitle, isLightTheme ? styles.songTitleLight : null, { fontSize: appleLayout.songTitle.fontSize, lineHeight: appleLayout.songTitle.lineHeight, textAlign: appleLayout.isPortrait ? 'left' : 'center' }]}
                numberOfLines={1}
                allowFontScaling={false}
              >
                {musicInfo.name || tvText.welcome}
              </TVText>
              <View style={[styles.metaRow, appleLayout.isPortrait ? styles.metaRowPortrait : null, { marginTop: appleLayout.metaRow.marginTop, justifyContent: appleLayout.isPortrait ? 'flex-start' : 'center' }]}>
                <TVText variant="body" style={[styles.songMeta, isLightTheme ? styles.songMetaLight : null, { fontSize: appleLayout.songMeta.fontSize, lineHeight: appleLayout.songMeta.lineHeight }]} numberOfLines={1}>
                  {musicInfo.id ? (musicInfo.singer || tvText.unknownSinger) : tvText.chooseMusicHint}
                </TVText>
                {qualityBadge && qualityBadgeVisual ? (
                  <View style={[styles.qualityBadge, qualityBadgeVisual.box]}>
                    <TVText variant="caption" color={qualityBadgeVisual.text} style={styles.qualityBadgeText} allowFontScaling={false}>
                      {qualityBadge.label}
                    </TVText>
                  </View>
                ) : null}
                {musicInfo.id && showPlayerSource && sourceName ? (
                  <TVText variant="body" style={[styles.sourceMeta, isLightTheme ? styles.sourceMetaLight : null, { fontSize: appleLayout.sourceMeta.fontSize, lineHeight: appleLayout.sourceMeta.lineHeight }]} numberOfLines={1}>
                    {sourceName}
                  </TVText>
                ) : null}
              </View>
            </View>

            {/* 3 行逐字扫光歌词（长按 OK 进入全屏歌词） */}
            <View
              style={[
                styles.lyricColumn,
                {
                  left: appleLayout.lyricColumn.left,
                  width: appleLayout.lyricColumn.width,
                  top: appleLayout.lyricColumn.top,
                  height: appleLayout.lyricColumn.height,
                },
              ]}
            >
              <Focusable
                key={`lyric_${hideKey}`}
                ref={lyricFocus.ref as any}
                style={styles.lyricStage}
                focusStyle={[styles.lyricStage, styles.lyricStageFocusRing]}
                onPress={handleTogglePlay}
                onLongPress={handleLyricLongPress}
                nextFocusUp={lyricSelfHandle}
                nextFocusDown={playSelfHandle ?? modeSelfHandle ?? lyricSelfHandle}
                nextFocusLeft={lyricSelfHandle}
                nextFocusRight={lyricSelfHandle}
              >
                <TVPlayerLiveLyricStage
                  mode="split"
                  trackId={musicInfo.id ?? ''}
                  parsedWordLines={parsedWordLines}
                  windowNeighbors={splitLyricRowLayout.neighbors}
                  isSmoothMode={isSmoothMode}
                  isPlay={isPlay}
                  playbackRate={playbackRate}
                  isLight={isLightTheme}
                  glowColor={auroraPalette.lyricGlow}
                  metrics={splitLyricStageMetrics}
                />
              </Focusable>
            </View>
          </View>
        ) : null}

        {fullscreenLyrics ? (
          <Pressable
            focusable={false}
            onPress={handleFsBackdropPress}
            style={[
              styles.fsLyricsRoot,
              {
                backgroundColor: isSmoothMode ? auroraPalette.smoothBg : auroraPalette.baseBg,
                paddingHorizontal: fsLyricMetrics.horizontalPadding,
              },
            ]}
          >
            {!isSmoothMode ? (
              <TVAuroraBackdrop
                dominantColor={dominant}
                isLight={isLightTheme}
                isPlaying={isPlay}
                animated
                intensity="fullscreen"
              />
            ) : null}
            {musicInfo.name ? (
              <View pointerEvents="none" style={styles.fsTopHeader}>
                <TVText
                  variant="body"
                  color={isLightTheme ? 'rgba(17,24,39,0.48)' : 'rgba(247,248,251,0.46)'}
                  style={styles.fsTopHeaderText}
                  numberOfLines={1}
                >
                  {musicInfo.singer ? `${musicInfo.name} · ${musicInfo.singer}` : musicInfo.name}
                </TVText>
                {qualityBadge && qualityBadgeVisual ? (
                  <View style={[styles.qualityBadge, styles.fsQualityBadge, qualityBadgeVisual.box]}>
                    <TVText
                      variant="caption"
                      color={qualityBadgeVisual.text}
                      style={styles.qualityBadgeText}
                      allowFontScaling={false}
                    >
                      {qualityBadge.label}
                    </TVText>
                  </View>
                ) : null}
              </View>
            ) : null}
            <View pointerEvents="none" style={styles.fsStatusHost}>
              <TVPlaybackStatusPill isLight={isLightTheme} compact />
            </View>
            <TVPlayerLiveLyricStage
              mode="fullscreen"
              trackId={musicInfo.id ?? ''}
              parsedWordLines={parsedWordLines}
              windowNeighbors={fsLyricMetrics.windowNeighbors}
              isSmoothMode={isSmoothMode}
              isPlay={isPlay}
              playbackRate={playbackRate}
              isLight={isLightTheme}
              glowColor={auroraPalette.lyricGlow}
              metrics={fsLyricStageMetrics}
            />
            {fsToolbarVisible ? (
              <View style={styles.fsToolbarHost}>
                <Pressable
                  focusable={false}
                  onPress={resetFsToolbarTimer}
                  style={[
                    styles.fsToolbar,
                    isLightTheme ? styles.fsToolbarLight : styles.fsToolbarDark,
                  ]}
                >
                  <Pressable
                    focusable={false}
                    onPress={handleFsStepDown}
                    style={[
                      styles.fsToolbarBtn,
                      isLightTheme ? styles.fsToolbarBtnLight : styles.fsToolbarBtnDark,
                      fsLyricMetrics.tierIndex <= 0 ? styles.fsToolbarBtnDisabled : null,
                      fsToolbarFocusIndex === 0
                        ? (isLightTheme ? styles.fsToolbarBtnFocusedLight : styles.fsToolbarBtnFocusedDark)
                        : null,
                    ]}
                  >
                    <TVText
                      variant="body"
                      color={fsToolbarFocusIndex === 0 ? (isLightTheme ? '#FFFFFF' : '#0B0F19') : (isLightTheme ? '#111827' : '#F5F7FB')}
                      style={styles.fsToolbarBtnText}
                      numberOfLines={1}
                    >
                      A- 缩小
                    </TVText>
                  </Pressable>

                  <View style={styles.fsToolbarStatus}>
                    <TVText
                      variant="body"
                      color={isLightTheme ? '#111827' : '#F5F7FB'}
                      style={styles.fsToolbarTierLabel}
                      numberOfLines={1}
                    >
                      {`字号：${fsLyricMetrics.label} (${fsLyricMetrics.tierIndex + 1}/${fsLyricMetrics.tierCount})`}
                    </TVText>
                    <View style={styles.fsToolbarDots}>
                      {Array.from({ length: fsLyricMetrics.tierCount }, (_, dotIdx) => (
                        <View
                          key={`fs_dot_${dotIdx}`}
                          style={[
                            styles.fsToolbarDot,
                            dotIdx <= fsLyricMetrics.tierIndex
                              ? { backgroundColor: palette.accent }
                              : { backgroundColor: isLightTheme ? 'rgba(15,23,42,0.18)' : 'rgba(255,255,255,0.24)' },
                            dotIdx === fsLyricMetrics.tierIndex ? styles.fsToolbarDotActive : null,
                          ]}
                        />
                      ))}
                    </View>
                  </View>

                  <Pressable
                    focusable={false}
                    onPress={handleFsStepUp}
                    style={[
                      styles.fsToolbarBtn,
                      isLightTheme ? styles.fsToolbarBtnLight : styles.fsToolbarBtnDark,
                      fsLyricMetrics.tierIndex >= fsLyricMetrics.tierCount - 1 ? styles.fsToolbarBtnDisabled : null,
                      fsToolbarFocusIndex === 1
                        ? (isLightTheme ? styles.fsToolbarBtnFocusedLight : styles.fsToolbarBtnFocusedDark)
                        : null,
                    ]}
                  >
                    <TVText
                      variant="body"
                      color={fsToolbarFocusIndex === 1 ? (isLightTheme ? '#FFFFFF' : '#0B0F19') : (isLightTheme ? '#111827' : '#F5F7FB')}
                      style={styles.fsToolbarBtnText}
                      numberOfLines={1}
                    >
                      A+ 放大
                    </TVText>
                  </Pressable>

                  <View style={[styles.fsToolbarDivider, { backgroundColor: isLightTheme ? 'rgba(15,23,42,0.14)' : 'rgba(255,255,255,0.18)' }]} />

                  <Pressable
                    focusable={false}
                    onPress={handleFsToolbarCloseExit}
                    style={[
                      styles.fsToolbarBtn,
                      isLightTheme ? styles.fsToolbarBtnLight : styles.fsToolbarBtnDark,
                      fsToolbarFocusIndex === 2
                        ? (isLightTheme ? styles.fsToolbarBtnFocusedLight : styles.fsToolbarBtnFocusedDark)
                        : null,
                    ]}
                  >
                    <TVText
                      variant="body"
                      color={fsToolbarFocusIndex === 2 ? (isLightTheme ? '#FFFFFF' : '#0B0F19') : (isLightTheme ? '#111827' : '#F5F7FB')}
                      style={styles.fsToolbarBtnText}
                      numberOfLines={1}
                    >
                      退出全屏
                    </TVText>
                  </Pressable>
                </Pressable>
                <TVText variant="caption" color={isLightTheme ? 'rgba(17,24,39,0.52)' : 'rgba(247,248,251,0.48)'} style={styles.fsToolbarHint}>
                  ← / → 切换 · OK 调节字号 · ↑ / 返回键收起工具条（4 秒无操作自动隐藏）
                </TVText>
              </View>
            ) : (
              <>
                <Animated.View pointerEvents="none" style={[styles.fsLyricHintWrap, { opacity: fsHintOpacity }]}>
                  <TVText variant="caption" color={isLightTheme ? 'rgba(17,24,39,0.45)' : 'rgba(247,248,251,0.38)'} style={styles.fsLyricHintText}>
                    {`按 ↓ / 菜单键调节字号（当前：${fsLyricMetrics.label}）· 按 OK / 返回键或轻点屏幕退出`}
                  </TVText>
                </Animated.View>
                {showTouchBackButton ? (
                  <Pressable
                    focusable={false}
                    onPress={handleFsTouchOpenToolbar}
                    style={[
                      styles.fsTouchSizeBtn,
                      isLightTheme ? styles.fsToolbarLight : styles.fsToolbarDark,
                    ]}
                  >
                    <TVText
                      variant="caption"
                      color={isLightTheme ? '#111827' : '#F5F7FB'}
                      style={styles.fsTouchSizeText}
                    >
                      {`A± 字号 · ${fsLyricMetrics.label}`}
                    </TVText>
                  </Pressable>
                ) : null}
              </>
            )}
          </Pressable>
        ) : null}
        {!fullscreenLyrics ? (
          <View style={[styles.dockOverlay, appleLayout.dockOverlay, { paddingHorizontal: appleLayout.isPortrait ? 20 : 24, paddingVertical: appleLayout.isPortrait ? 18 : 14, borderRadius: appleLayout.isPortrait ? 32 : 26, borderWidth: 1, backgroundColor: isLightTheme ? 'rgba(255,255,255,0.90)' : 'rgba(24,26,34,0.88)', borderColor: isLightTheme ? 'rgba(15,23,42,0.10)' : 'rgba(255,255,255,0.14)' }]}>
            <TVPlayerLiveDock light={isLightTheme} style={styles.dock} controlsStyle={undefined} layout="inline">
              <View style={[styles.primaryControls, { gap: appleLayout.isPortrait ? 36 : 40 }]}>
                <TVRoundControl ref={modeFocus.ref as any} label={getPlayModeName(playMode)} iconName={getPlayModeIconName(playMode)} light={isLightTheme} size={appleLayout.controlSmall} onPress={togglePlayMode} onTVFocusChange={handleControlFocusChange} accessibilityLabel={getPlayModeName(playMode)} nextFocusUp={lyricSelfHandle ?? modeSelfHandle} nextFocusLeft={modeSelfHandle} nextFocusRight={prevSelfHandle ?? playSelfHandle ?? modeSelfHandle} nextFocusDown={queueSelfHandle ?? modeSelfHandle} />
                <TVRoundControl ref={prevFocus.ref as any} label={tvText.controlPrev} iconName="prevMusic" light={isLightTheme} size={appleLayout.controlSmall} onPress={handlePrevPress} onTVFocusChange={handleControlFocusChange} accessibilityLabel={tvText.controlPrev} nextFocusUp={lyricSelfHandle ?? prevSelfHandle} nextFocusLeft={modeSelfHandle ?? prevSelfHandle} nextFocusRight={playSelfHandle ?? prevSelfHandle} nextFocusDown={topQueueSelfHandle ?? prevSelfHandle} />
                <TVRoundControl ref={playFocus.ref as any} label={showAsPlaying ? tvText.pause : tvText.playNow} iconName={showAsPlaying ? 'pause' : 'play'} primary light={isLightTheme} size={appleLayout.controlPrimary} onPress={handleTogglePlay} onTVFocusChange={handleControlFocusChange} hasTVPreferredFocus nextFocusUp={lyricSelfHandle ?? playSelfHandle} nextFocusLeft={prevSelfHandle ?? modeSelfHandle ?? playSelfHandle} nextFocusRight={nextSelfHandle ?? playSelfHandle} nextFocusDown={queueSelfHandle ?? playSelfHandle} />
                <TVRoundControl ref={nextFocus.ref as any} label={tvText.controlNext} iconName="nextMusic" light={isLightTheme} size={appleLayout.controlSmall} onPress={handleNextPress} onTVFocusChange={handleControlFocusChange} accessibilityLabel={tvText.controlNext} nextFocusUp={lyricSelfHandle ?? nextSelfHandle} nextFocusLeft={playSelfHandle ?? nextSelfHandle} nextFocusRight={loveSelfHandle ?? nextSelfHandle} nextFocusDown={topQueueSelfHandle ?? nextSelfHandle} />
                <TVRoundControl ref={loveFocus.ref as any} label={isCurrentLoved ? '♥' : '♡'} active={isCurrentLoved} activeColor={isLightTheme ? '#E11D48' : '#FF4D6D'} light={isLightTheme} size={appleLayout.controlSmall} onPress={handleToggleLovePress} onTVFocusChange={handleControlFocusChange} accessibilityLabel={isCurrentLoved ? '取消收藏' : '收藏歌曲'} nextFocusUp={lyricSelfHandle ?? loveSelfHandle} nextFocusLeft={nextSelfHandle ?? loveSelfHandle} nextFocusRight={loveSelfHandle} nextFocusDown={loveSelfHandle} />
              </View>
            </TVPlayerLiveDock>
            <View style={styles.dockFooter}>
              <Focusable
                ref={qualityBtnFocusRef.current as any}
                style={[styles.footerChip, isLightTheme ? styles.footerChipLight : null]}
                focusStyle={[styles.footerChipFocus, isLightTheme ? styles.footerChipFocusLight : null]}
                onPress={handleOpenQualityPicker}
                onTVFocusChange={handleControlFocusChange}
                nextFocusUp={modeSelfHandle ?? queueSelfHandle}
                nextFocusDown={qualityBtnHandle}
                nextFocusLeft={qualityBtnHandle}
                nextFocusRight={fsLyricBtnHandle ?? queueSelfHandle}
              >
                {focused => (
                  <TVText variant="caption" color={focused ? palette.focusText : (isLightTheme ? '#1D4ED8' : '#FFD97D')} style={styles.footerChipText} allowFontScaling={false}>
                    {`音质：${qualityCycleLabel}`}
                  </TVText>
                )}
              </Focusable>
              <Focusable
                ref={footerFsLyricFocus.ref as any}
                style={[styles.footerChip, isLightTheme ? styles.footerChipLight : null]}
                focusStyle={[styles.footerChipFocus, isLightTheme ? styles.footerChipFocusLight : null]}
                onPress={handleOpenFullscreenLyrics}
                onTVFocusChange={handleControlFocusChange}
                nextFocusUp={playSelfHandle ?? modeSelfHandle}
                nextFocusDown={fsLyricBtnHandle}
                nextFocusLeft={qualityBtnHandle}
                nextFocusRight={queueSelfHandle}
              >
                {focused => (
                  <TVText variant="caption" color={focused ? palette.focusText : (isLightTheme ? '#111827' : '#ffffff')} style={styles.footerChipText} allowFontScaling={false}>
                    全屏歌词
                  </TVText>
                )}
              </Focusable>
              <Focusable
                ref={queueFocus.ref as any}
                style={[styles.footerChip, isLightTheme ? styles.footerChipLight : null]}
                focusStyle={[styles.footerChipFocus, isLightTheme ? styles.footerChipFocusLight : null]}
                onPress={handleOpenQueueDrawer}
                onTVFocusChange={handleControlFocusChange}
                accessibilityLabel="播放列表"
                nextFocusUp={loveSelfHandle ?? nextSelfHandle}
                nextFocusDown={queueSelfHandle}
                nextFocusLeft={fsLyricBtnHandle}
                nextFocusRight={queueSelfHandle}
              >
                {focused => (
                  <TVText variant="caption" color={focused ? palette.focusText : (isLightTheme ? '#111827' : '#ffffff')} style={styles.footerChipText} allowFontScaling={false}>
                    播放列表
                  </TVText>
                )}
              </Focusable>
            </View>
          </View>
        ) : null}
        {queueDrawerOpen ? (
          <TVPlayerLiveQueueDrawer
            componentId={componentId}
            currentMusicId={musicInfo.id}
            playModeLabel={getPlayModeName(playMode)}
            onManageItem={handleManageQueueItem}
            onOpenSonglistPicker={openSonglistPicker}
            onOpenClearQueueConfirm={openClearQueueConfirm}
            onClose={handleCloseQueueDrawer}
          />
        ) : null}
        <TVDialog
          visible={!!localDialog}
          resetKey={localDialog}
          title={localDialog?.title ?? ''}
          message={localDialog?.message}
          buttons={localDialog?.buttons ?? []}
          onDismiss={handleDialogDismiss}
        />
        <TVTouchBackButton componentId={componentId} light={isLightTheme} onPress={handleTouchBack} style={styles.touchBack} />
      </View>
    </TVAppleScaffold>
  )
}

const styles: Record<string, ViewStyle | TextStyle | ImageStyle | any> = {
  scaffoldContent: { overflow: 'hidden', paddingHorizontal: 0, paddingTop: 0, paddingBottom: 0 },
  root: { flex: 1 },
  playbackBackdrop: {
    position: 'absolute',
    left: -tvSize(66),
    right: -tvSize(66),
    top: -tvSize(20),
    bottom: -tvSize(18),
    overflow: 'visible',
  },
  playbackBackdropLight: {
    backgroundColor: '#F2F4F8',
  },
  backdropImage: {
    position: 'absolute',
    opacity: 0.42,
  },
  backdropImageLight: {
    opacity: 0.28,
  },
  backdropImageScrim: {
    flex: 1,
    backgroundColor: 'rgba(5,6,10,0.72)',
  },
  backdropImageScrimLight: {
    backgroundColor: 'rgba(244,246,251,0.56)',
  },
  backdropLightWash: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(246,248,252,0.24)',
  },
  backdropDeepWash: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(3,4,8,0.28)',
  },
  nowPlayingArea: { flex: 1, minHeight: 0 },
  dockOverlay: {
    position: 'absolute',
    zIndex: 30,
    paddingTop: 4,
    paddingBottom: 0,
    paddingHorizontal: 0,
    borderRadius: 0,
    overflow: 'hidden',
    backgroundColor: 'transparent',
    borderWidth: 0,
    borderColor: 'transparent',
  },
  dockScrimTop: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(255,255,255,0.035)',
  },
  dockHeader: {
    minHeight: 42,
    marginBottom: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 18,
  },
  dockTrackCopy: {
    flex: 1,
    minWidth: 0,
  },
  dockTrackTitle: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '900',
  },
  dockTrackMeta: {
    marginTop: 3,
    color: 'rgba(216,230,255,0.72)',
    fontSize: 14,
  },
  dockStatePill: {
    minHeight: 32,
    paddingHorizontal: 12,
    borderRadius: 999,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(216,230,255,0.09)',
    borderWidth: 1,
    borderColor: 'rgba(216,230,255,0.16)',
  },
  dockStateText: { color: tvColors.primaryHigh, fontWeight: '800' },
  albumColumn: { position: 'absolute', justifyContent: 'center' },
  coverStage: { justifyContent: 'center' },
  coverGlow: {
    position: 'absolute',
    width: 280,
    height: 280,
    backgroundColor: 'rgba(255,255,255,0.055)',
  },
  recordDisc: {
    position: 'absolute',
    width: 184,
    height: 184,
    borderRadius: 92,
    right: 8,
    top: 54,
    backgroundColor: 'rgba(8,10,16,0.86)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  recordRingOuter: {
    position: 'absolute',
    width: 142,
    height: 142,
    borderRadius: 71,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.10)',
  },
  recordRingInner: {
    position: 'absolute',
    width: 92,
    height: 92,
    borderRadius: 46,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  recordCenter: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(216,230,255,0.18)',
    borderWidth: 1,
    borderColor: 'rgba(216,230,255,0.30)',
  },
  coverBackplate: {
    position: 'absolute',
    width: 250,
    height: 250,
    borderRadius: 42,
    left: -8,
    top: 34,
    backgroundColor: 'rgba(216,230,255,0.10)',
  },
  coverWrap: {
    padding: 1,
    backgroundColor: 'rgba(255,255,255,0.16)',
    shadowColor: '#000000',
    shadowOpacity: 0.62,
    shadowRadius: 34,
    shadowOffset: { width: 0, height: 18 },
    elevation: 28,
  },
  coverWrapSmooth: {
    shadowOpacity: 0,
    elevation: 0,
  },
  cover: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: tvColors.surfaceWarm },
  coverImage: { width: '100%', height: '100%' },
  coverStatusPill: {
    position: 'absolute',
    left: tvSize(12),
    bottom: tvSize(12),
    zIndex: 6,
  },
  statusPill: {
    position: 'absolute',
    left: 22,
    bottom: 28,
    minHeight: 34,
    paddingHorizontal: 13,
    borderRadius: 999,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(6,8,14,0.58)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  levelMeter: { flexDirection: 'row', alignItems: 'flex-end', gap: 3, height: 16 },
  levelBar: { width: 4, borderRadius: 2, backgroundColor: tvColors.primaryHigh },
  levelBarLow: { height: 8 },
  levelBarMid: { height: 12 },
  levelBarTall: { height: 16 },
  levelBarIdle: { height: 5, backgroundColor: 'rgba(247,248,251,0.46)' },
  statusText: { color: tvColors.text, fontWeight: '800' },
  coverShelf: {
    width: 210,
    height: 30,
    marginTop: 12,
    marginLeft: 18,
    borderRadius: 999,
    backgroundColor: 'rgba(0,0,0,0.28)',
    transform: [{ scaleY: 0.5 }],
  },
  songIdentity: { alignItems: 'center' },
  songIdentityDimmed: { opacity: 0 },
  songTitle: { marginTop: 0, fontWeight: '800', textAlign: 'center' },
  metaRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  songMeta: { color: 'rgba(247,248,251,0.66)', flexShrink: 1, textAlign: 'center' },
  metaDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: 'rgba(216,230,255,0.55)' },
  coverGlowLight: {
    backgroundColor: 'rgba(15,23,42,0.06)',
  },
  coverWrapLight: {
    backgroundColor: 'rgba(15,23,42,0.10)',
    shadowOpacity: 0.18,
    elevation: 14,
  },
  coverLight: {
    backgroundColor: '#E5E7EB',
  },
  songTitleLight: {
    color: '#111827',
  },
  songMetaLight: {
    color: '#4B5563',
  },
  metaDotLight: {
    backgroundColor: 'rgba(17,24,39,0.32)',
  },
  sourceMeta: { color: tvColors.primaryHigh, maxWidth: tvSize(180), flexShrink: 1 },
  sourceMetaLight: { color: '#1D4ED8' },
  qualityBadge: {
    minHeight: tvSize(22),
    paddingHorizontal: tvSize(7),
    paddingVertical: tvSize(2),
    borderRadius: tvSize(6),
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
  qualityBadgeText: {
    fontSize: tvFont(12),
    lineHeight: tvFont(15),
    fontWeight: '900',
    letterSpacing: 0.4,
    includeFontPadding: false,
    textAlignVertical: 'center',
  },
  qualityGoldDark: { backgroundColor: 'rgba(245,196,81,0.18)', borderColor: 'rgba(245,196,81,0.58)' },
  qualityGoldLight: { backgroundColor: 'rgba(217,119,6,0.12)', borderColor: 'rgba(217,119,6,0.42)' },
  qualityBlueDark: { backgroundColor: 'rgba(77,163,255,0.20)', borderColor: 'rgba(77,163,255,0.54)' },
  qualityBlueLight: { backgroundColor: 'rgba(0,122,255,0.12)', borderColor: 'rgba(0,122,255,0.38)' },
  qualityCyanDark: { backgroundColor: 'rgba(52,211,153,0.18)', borderColor: 'rgba(52,211,153,0.48)' },
  qualityCyanLight: { backgroundColor: 'rgba(4,120,87,0.11)', borderColor: 'rgba(4,120,87,0.34)' },
  qualityNeutralDark: { backgroundColor: 'rgba(255,255,255,0.12)', borderColor: 'rgba(255,255,255,0.28)' },
  qualityNeutralLight: { backgroundColor: 'rgba(15,23,42,0.08)', borderColor: 'rgba(15,23,42,0.22)' },
  ambientProgressTrack: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: 2,
    backgroundColor: 'rgba(255,255,255,0.08)',
    zIndex: 25,
  },
  ambientProgressTrackLight: {
    backgroundColor: 'rgba(15,23,42,0.08)',
  },
  ambientProgressFill: {
    height: '100%',
    backgroundColor: 'rgba(245,247,250,0.72)',
  },
  ambientProgressFillLight: {
    backgroundColor: 'rgba(0,122,255,0.72)',
  },
  lyricColumn: { position: 'absolute', minWidth: 0, justifyContent: 'center' },
  lyricBackdrop: {
    position: 'absolute',
    left: -24,
    right: -24,
    top: 36,
    bottom: 36,
    borderRadius: 42,
    backgroundColor: 'rgba(4,6,12,0.26)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.075)',
  },
  lyricAccent: {
    position: 'absolute',
    left: -8,
    top: 52,
    width: 4,
    height: 122,
    borderRadius: 4,
    backgroundColor: 'rgba(216,230,255,0.55)',
  },
  lyricStage: { flex: 1, justifyContent: 'center', minHeight: 0, paddingTop: 0, paddingLeft: 0 },
  lyricStageFocused: { backgroundColor: 'transparent', borderWidth: 0, shadowOpacity: 0, elevation: 0, transform: [{ scale: 1 }] },
  fsLyricsRoot: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, zIndex: 40, elevation: 32, overflow: 'hidden', justifyContent: 'center', paddingHorizontal: tvSize(56) },
  fsTopHeader: { position: 'absolute', top: tvSize(24), left: tvSize(128), right: tvSize(128), flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: tvSize(8), zIndex: 42 },
  fsTopHeaderText: { fontSize: tvFont(16), fontWeight: '600', textAlign: 'center', flexShrink: 1 },
  fsQualityBadge: { opacity: 0.85 },
  fsStatusHost: {
    position: 'absolute',
    top: tvSize(58),
    left: tvSize(80),
    right: tvSize(80),
    alignItems: 'center',
    zIndex: 42,
  },
  fsLyricHintWrap: { position: 'absolute', left: tvSize(40), right: tvSize(40), bottom: tvSize(4), alignItems: 'center' },
  fsLyricHintText: { textAlign: 'center' },
  fsToolbarHost: { position: 'absolute', left: 0, right: 0, bottom: tvSize(22), alignItems: 'center', gap: tvSize(8), zIndex: 45 },
  fsToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: tvSize(14),
    paddingHorizontal: tvSize(18),
    paddingVertical: tvSize(12),
    borderRadius: 999,
    borderWidth: 1,
  },
  fsToolbarDark: {
    backgroundColor: 'rgba(14,18,28,0.88)',
    borderColor: 'rgba(255,255,255,0.20)',
  },
  fsToolbarLight: {
    backgroundColor: 'rgba(255,255,255,0.92)',
    borderColor: 'rgba(15,23,42,0.16)',
  },
  fsToolbarBtn: {
    minHeight: tvSize(42),
    paddingHorizontal: tvSize(18),
    borderRadius: 999,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fsToolbarBtnDark: {
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderColor: 'rgba(255,255,255,0.16)',
  },
  fsToolbarBtnLight: {
    backgroundColor: 'rgba(15,23,42,0.06)',
    borderColor: 'rgba(15,23,42,0.12)',
  },
  fsToolbarBtnDisabled: {
    opacity: 0.45,
  },
  fsToolbarBtnFocusedDark: {
    backgroundColor: '#F5F7FB',
    borderColor: '#FFFFFF',
    transform: [{ scale: 1.05 }],
  },
  fsToolbarBtnFocusedLight: {
    backgroundColor: '#111827',
    borderColor: '#111827',
    transform: [{ scale: 1.05 }],
  },
  fsToolbarBtnText: {
    fontSize: tvFont(16),
    fontWeight: '800',
  },
  fsToolbarStatus: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: tvSize(6),
    gap: tvSize(6),
  },
  fsToolbarTierLabel: {
    fontSize: tvFont(15),
    fontWeight: '800',
  },
  fsToolbarDots: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: tvSize(6),
  },
  fsToolbarDot: {
    width: tvSize(7),
    height: tvSize(7),
    borderRadius: 999,
  },
  fsToolbarDotActive: {
    width: tvSize(16),
  },
  fsToolbarDivider: {
    width: 1,
    height: tvSize(26),
  },
  fsToolbarHint: {
    textAlign: 'center',
  },
  fsTouchSizeBtn: {
    position: 'absolute',
    right: tvSize(32),
    bottom: tvSize(20),
    minHeight: tvSize(40),
    paddingHorizontal: tvSize(16),
    borderRadius: 999,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fsTouchSizeText: {
    fontSize: tvFont(15),
    fontWeight: '800',
  },
  touchBack: { position: 'absolute', left: tvSize(28), top: tvSize(24), zIndex: 55, elevation: 34 },
  // 进度条内缩（v1.9.25 实测反馈「进度条溢出」）：dock 横向留白，
  // 进度条/时间行不再贴边更不出屏
  dock: { paddingHorizontal: tvSize(30), paddingBottom: 0, marginTop: 0 },
  primaryControls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 20, marginTop: 0 },
  stageRoot: { flex: 1, minHeight: 0, position: 'relative' },
  topHeader: { position: 'absolute', left: 0, right: 0, height: tvSize(44), flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', zIndex: 12 },
  topHeaderText: { fontSize: tvSize(14), fontWeight: '600', letterSpacing: 1 },
  topQueueBtn: { minHeight: tvSize(38), paddingHorizontal: tvSize(16), borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', alignItems: 'center', justifyContent: 'center' },
  topQueueBtnLight: { backgroundColor: 'rgba(255,255,255,0.85)', borderColor: 'rgba(15,23,42,0.12)' },
  topQueueBtnFocus: { backgroundColor: '#FFFFFF', borderColor: '#FFFFFF' },
  topQueueBtnFocusLight: { backgroundColor: '#007AFF', borderColor: '#007AFF' },
  topQueueBtnText: { fontSize: tvSize(14), fontWeight: '700' },
  metaRowPortrait: { alignItems: 'center' },
  lyricStageFocusRing: { borderRadius: tvSize(18), backgroundColor: 'rgba(255,255,255,0.03)' },
  dockFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: tvSize(14), paddingTop: tvSize(12), borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.10)' },
  footerChip: { minHeight: tvSize(34), paddingHorizontal: tvSize(16), borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.07)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
  footerChipLight: { backgroundColor: 'rgba(15,23,42,0.05)', borderColor: 'rgba(15,23,42,0.10)' },
  footerChipFocus: { backgroundColor: '#FFFFFF', borderColor: '#FFFFFF' },
  footerChipFocusLight: { backgroundColor: '#007AFF', borderColor: '#007AFF' },
  footerChipText: { fontSize: tvSize(14), fontWeight: '700' },
  
}

export default memo(TVPlayer)
