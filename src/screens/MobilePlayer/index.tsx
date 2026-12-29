import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Alert,
  FlatList,
  ImageBackground,
  Modal,
  TouchableOpacity,
  View,
  useWindowDimensions,
  type TextStyle,
  type ViewStyle,
} from 'react-native'
import { pop, navigations } from '@/navigation'
import { useBackHandler } from '@/utils/hooks/useBackHandler'
import StatusBar from '@/components/common/StatusBar'
import { Icon } from '@/components/common/Icon'
import Text from '@/components/common/Text'
import Image, { defaultHeaders } from '@/components/common/Image'
import { optimizeTVCoverUrl } from '@/utils/tvImageUrl'
import { useIsPlay, usePlayerMusicInfo } from '@/store/player/hook'
import { playNext, playPrev, setMusicUrl, togglePlay } from '@/core/player/player'
import { updateSetting } from '@/core/common'
import { MUSIC_TOGGLE_MODE, MUSIC_TOGGLE_MODE_LIST } from '@/config/constant'
import { useSettingValue } from '@/store/setting/hook'
import { toast } from '@/utils/tools'
import { useStatusbarHeight } from '@/store/common/hook'
import { setComponentId } from '@/core/common'
import { getListMusicSync } from '@/utils/listManage'
import { COMPONENT_IDS, NAV_SHEAR_NATIVE_IDS, LIST_IDS } from '@/config/constant'
import { getDominantColor } from '@/utils/nativeModules/utils'
import TVVinylDisc from '@/components/TV/TVVinylDisc'
import TVVinylTonearm from '@/components/TV/TVVinylTonearm'
import TVAuroraBackdrop from '@/components/TV/TVAuroraBackdrop'
import TVKaraokeLyricLine from '@/components/TV/TVKaraokeLyricLine'
import { buildAuroraPalette } from '@/screens/TV/playerAurora'
import { buildLyricWindow } from '@/screens/TV/playerLyrics'
import { resolveTVFallbackLyricText } from '@/screens/TV/playerLyricStyle'
import { parseLxLyric, resolveLineWordTokens } from '@/screens/TV/playerWordLyrics'
import { isDisplayLyric } from '@/screens/TV/lyricFilter'
import { useLrcPlay, useLrcSet } from '@/plugins/lyric'
import { useTVLyricStatus } from '@/core/tvLyricStatus'
import TimeoutExitEditModal, { useTimeInfo, type TimeoutExitEditModalType } from '@/components/TimeoutExitEditModal'
import MusicAddModal, { type MusicAddModalType } from '@/components/MusicAddModal'
import DesktopLyricEnable, { type DesktopLyricEnableType } from '@/components/DesktopLyricEnable'
import { useMobileTrackMeta, useCurrentLove } from '../Mobile/useMobilePlayData'
import { MobileProgressBar } from './MobileProgressBar'
import { MobilePlayerQueueModal } from './MobilePlayerQueueModal'
import commonState from '@/store/common/state'

/** 主视图 3 行逐字歌词窗（订阅歌词状态，独立 memo 不重绘黑胶与控制栏） */
const VinylThreeLineLyric = memo(({
  trackId,
  parsedWordLines,
  isPlay,
  playbackRate,
  onTapLine,
}: {
  trackId: string
  parsedWordLines: ReturnType<typeof parseLxLyric>
  isPlay: boolean
  playbackRate: number
  onTapLine?: () => void
}) => {
  const lyricPlay = useLrcPlay()
  const lyricLines = useLrcSet()
  const lyricStatus = useTVLyricStatus(trackId)
  const activeIdx = lyricPlay.line >= 0 && lyricPlay.line < lyricLines.length ? lyricPlay.line : -1
  const fallback = useMemo(() => resolveTVFallbackLyricText({
    hasTrack: Boolean(trackId),
    activeLineText: lyricPlay.text,
    hasDisplayableActiveLine: isDisplayLyric(lyricPlay.text),
    lyricStatus,
    hasLoadedLyricLines: lyricLines.length > 0,
    chooseSongFirstText: '点按搜索想听的歌',
  }), [lyricLines.length, lyricPlay.text, lyricStatus, trackId])
  const rows = useMemo(() => buildLyricWindow(lyricLines, activeIdx, fallback, 1), [activeIdx, fallback, lyricLines])

  const activeRow = rows.find(r => r.active) ?? null
  const activeTokens = useMemo(() => {
    if (!activeRow || activeRow.key === 'fallback' || typeof activeRow.timeMs !== 'number') return []
    return resolveLineWordTokens({
      parsedWordLines,
      lineTimeMs: activeRow.timeMs,
      nextLineTimeMs: activeRow.nextTimeMs,
      text: activeRow.text,
    }).tokens
  }, [activeRow, parsedWordLines])

  return (
    <TouchableOpacity activeOpacity={0.85} onPress={onTapLine} style={styles.threeLineBox}>
      {rows.map(row => {
        if (!row.active) {
          return (
            <Text key={row.key} numberOfLines={1} size={15} color="rgba(255,255,255,0.40)" style={styles.nearLyric}>
              {row.text}
            </Text>
          )
        }
        if (typeof row.timeMs === 'number' && activeTokens.length) {
          return (
            <View key={row.key} style={styles.activeLyricWrap}>
              <TVKaraokeLyricLine
                lineKey={`mb_${row.key}`}
                text={row.text}
                tokens={activeTokens}
                lineStartMs={row.timeMs}
                isPlay={isPlay}
                playbackRate={playbackRate}
                isLight={false}
                fontSize={22}
                lineHeight={32}
                centered
                glowColor="rgba(255,200,140,0.35)"
              />
            </View>
          )
        }
        return (
          <Text key={row.key} numberOfLines={2} size={21} color="#ffffff" style={styles.activeLyricPlain}>
            {row.text}
          </Text>
        )
      })}
    </TouchableOpacity>
  )
})

/** 全屏歌词列表（点任意一行直接跳转播放该行） */
const MobileFullLyricList = memo(({
  trackId,
  isPlay,
}: {
  trackId: string
  isPlay: boolean
}) => {
  const lyricLines = useLrcSet()
  const { line: activeLine } = useLrcPlay()
  const listRef = useRef<FlatList>(null)

  useEffect(() => {
    if (!lyricLines.length || activeLine < 0 || activeLine >= lyricLines.length) return
    const t = setTimeout(() => {
      try {
        listRef.current?.scrollToIndex({ index: activeLine, viewPosition: 0.42, animated: true })
      } catch { /* ignore */ }
    }, 120)
    return () => clearTimeout(t)
  }, [activeLine, lyricLines.length])

  const handleLinePress = useCallback((time?: number) => {
    if (typeof time === 'number' && time >= 0) {
      global.app_event.setProgress(time / 1000)
      if (!isPlay) togglePlay()
    }
  }, [isPlay])

  return (
    <FlatList
      ref={listRef}
      data={lyricLines}
      keyExtractor={(item, i) => `${i}_${item.text}`}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{ paddingVertical: 240, paddingHorizontal: 24 }}
      onScrollToIndexFailed={({ index }) => {
        setTimeout(() => {
          try { listRef.current?.scrollToIndex({ index, viewPosition: 0.42, animated: true }) } catch { /* ignore */ }
        }, 250)
      }}
      renderItem={({ item, index }) => {
        const active = index === activeLine
        return (
          <TouchableOpacity onPress={() => handleLinePress(item.time)} activeOpacity={0.7} style={styles.fullLineWrap}>
            <Text size={active ? 24 : 17} color={active ? '#ffffff' : 'rgba(255,255,255,0.42)'} style={[styles.fullLineText, active ? { fontWeight: '800' } : { fontWeight: '500' }]}>
              {item.text}
            </Text>
            {active && item.extendedLyrics[0] ? (
              <Text size={14} color="rgba(255,255,255,0.62)" style={styles.fullLineTrans}>{item.extendedLyrics[0]}</Text>
            ) : null}
          </TouchableOpacity>
        )
      }}
      ListEmptyComponent={(
        <View style={{ alignItems: 'center', marginTop: 60 }}>
          <Text size={18} color="rgba(255,255,255,0.65)">纯音乐 / 暂无歌词</Text>
        </View>
      )}
    />
  )
})

const getPlayModeIcon = (mode?: LX.AppSetting['player.togglePlayMethod']): React.ComponentProps<typeof Icon>['name'] => {
  switch (mode) {
    case MUSIC_TOGGLE_MODE.random: return 'list-random'
    case MUSIC_TOGGLE_MODE.list: return 'list-order'
    case MUSIC_TOGGLE_MODE.singleLoop: return 'single-loop'
    case MUSIC_TOGGLE_MODE.none: return 'single'
    default: return 'list-loop'
  }
}

const MobilePlayer = memo(({ componentId }: { componentId: string }) => {
  const { width: winW, height: winH } = useWindowDimensions()
  const statusBarHeight = useStatusbarHeight()
  const musicInfo = usePlayerMusicInfo()
  const isPlay = useIsPlay()
  const playbackRate = useSettingValue('player.playbackRate') || 1
  const playMode = useSettingValue('player.togglePlayMethod')
  const playQualitySetting = useSettingValue('player.playQuality')
  const desktopLyricEnabled = useSettingValue('desktopLyric.enable')
  const { qualityBadge, sourceName } = useMobileTrackMeta()
  const { isLoved, toggleLove } = useCurrentLove()

  const [page, setPage] = useState<'vinyl' | 'lyric'>('vinyl')
  const [queueVisible, setQueueVisible] = useState(false)
  const [qualityModalVisible, setQualityModalVisible] = useState(false)

  const timeoutRef = useRef<TimeoutExitEditModalType>(null)
  const timeInfo = useTimeInfo()
  const musicAddRef = useRef<MusicAddModalType>(null)
  const desktopLyricRef = useRef<DesktopLyricEnableType>(null)

  useEffect(() => {
    setComponentId(COMPONENT_IDS.playDetail, componentId)
  }, [componentId])

  const handleBack = useCallback(() => {
    const cid = commonState.componentIds.playDetail ?? componentId
    void pop(cid)
    return true
  }, [componentId])
  useBackHandler(handleBack)

  // 专辑主色 → 流光氛围色板
  const [dominant, setDominant] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    setDominant(null)
    if (!musicInfo.pic) return
    const thumb = optimizeTVCoverUrl(musicInfo.pic, 180) ?? musicInfo.pic
    void getDominantColor(thumb).then(c => { if (alive && c) setDominant(c) }).catch(() => { })
    return () => { alive = false }
  }, [musicInfo.pic])

  const auroraPalette = useMemo(() => buildAuroraPalette(dominant, false), [dominant])
  const parsedWordLines = useMemo(() => parseLxLyric(musicInfo.lxlrc), [musicInfo.lxlrc])

  const backdropSource = useMemo(() => {
    if (!musicInfo.pic) return null
    return { uri: optimizeTVCoverUrl(musicInfo.pic, 200) ?? musicInfo.pic, headers: defaultHeaders }
  }, [musicInfo.pic])

  // 布局度量（竖屏手机：黑胶直径随屏宽收缩，保证歌词+控制区完整不溢出）
  const padX = 22
  const maxDiscByH = Math.max(170, Math.round(winH * 0.34))
  const discSize = Math.min(Math.round(winW * 0.66), maxDiscByH, 300)

  const handleTogglePlayMode = useCallback(() => {
    let idx = MUSIC_TOGGLE_MODE_LIST.indexOf(playMode)
    if (++idx >= MUSIC_TOGGLE_MODE_LIST.length) idx = 0
    const next = MUSIC_TOGGLE_MODE_LIST[idx]
    updateSetting({ 'player.togglePlayMethod': next })
    toast(
      next === 'listLoop' ? '列表循环'
        : next === 'random' ? '随机播放'
          : next === 'list' ? '顺序播放'
            : next === 'singleLoop' ? '单曲循环' : '单曲播放（不循环）',
    )
  }, [playMode])

  const handleSelectQuality = useCallback((q: LX.Quality) => {
    setQualityModalVisible(false)
    updateSetting({ 'player.playQuality': q })
    const label = q === 'flac24bit' ? 'Hi-Res 24bit' : q === 'flac' ? 'FLAC 无损' : q === '320k' ? '320K 高品' : '128K 标准'
    toast(`目标音质已设为 ${label}`)
    // 直接调用播放器内核重新拉取链接并自动回到当前播放进度续播
    const playerStateMod = require('@/store/player/state').default
    const currentPlayTrack = playerStateMod.playMusicInfo
    if (currentPlayTrack?.musicInfo) {
      const m = 'progress' in currentPlayTrack.musicInfo
        ? currentPlayTrack.musicInfo.metadata.musicInfo
        : currentPlayTrack.musicInfo
      if (m && m.source !== 'local') {
        toast(`正在切换至 ${label}，即将按新音质播放…`, 'long')
        setMusicUrl(m as LX.Music.MusicInfo, true)
      }
    }
  }, [])

  const qualitySettingLabel = playQualitySetting === 'flac24bit' ? 'Hi-Res'
    : playQualitySetting === 'flac' ? 'FLAC'
      : playQualitySetting === '320k' ? '320K' : '128K'

  const showMoreMenu = useCallback(() => {
    Alert.alert('更多功能', undefined, [
      {
        text: desktopLyricEnabled ? '关闭桌面悬浮歌词' : '开启桌面悬浮歌词',
        onPress: () => desktopLyricRef.current?.setEnabled(!desktopLyricEnabled),
      },
      {
        text: '歌曲评论',
        onPress: () => {
          if (!musicInfo.id) return
          const playMusicState = require('@/store/player/state').default.playMusicInfo
          const raw = playMusicState?.musicInfo
          const track = raw ? ('progress' in raw ? raw.metadata.musicInfo : raw) : musicInfo
          if (track?.meta) navigations.pushCommentScreen(componentId, track as LX.Music.MusicInfo)
        },
      },
      {
        text: '收藏到指定歌单',
        onPress: () => {
          const trackId = musicInfo.id
          if (!trackId) return
          const all = getListMusicSync(LIST_IDS.DEFAULT) as LX.Music.MusicInfo[]
          const found = all.find(m => m.id === trackId)
          const track = found ?? (musicInfo as unknown as LX.Music.MusicInfo)
          musicAddRef.current?.show({ musicInfo: track, listId: '', isMove: false })
        },
      },
      {
        text: '定时关闭',
        onPress: () => timeoutRef.current?.show(),
      },
      { text: '取消', style: 'cancel' },
    ])
  }, [componentId, desktopLyricEnabled, musicInfo])

  return (
    <View style={styles.root} nativeID={NAV_SHEAR_NATIVE_IDS.playDetail_header}>
      <StatusBar />
      {/* 背景层：封面模糊大图 + 流光色板 */}
      {backdropSource ? (
        <ImageBackground source={backdropSource} blurRadius={24} resizeMode="cover" style={styles.backdropImg}>
          <View style={styles.backdropScrim} />
        </ImageBackground>
      ) : (
        <View style={[styles.backdropImg, { backgroundColor: auroraPalette.smoothBg }]} />
      )}
      <TVAuroraBackdrop dominantColor={dominant} isLight={false} isPlaying={isPlay} intensity="normal" animated />

      {/* 顶部栏 */}
      <View style={[styles.topBar, { height: 54 + statusBarHeight, paddingTop: statusBarHeight }]}>
        <TouchableOpacity onPress={handleBack} style={styles.topBtn} activeOpacity={0.7}>
          <Icon name="chevron-left" color="#ffffff" rawSize={26} />
        </TouchableOpacity>
        <TouchableOpacity style={styles.topTitleWrap} onPress={() => setPage(p => p === 'vinyl' ? 'lyric' : 'vinyl')} activeOpacity={0.8}>
          <Text size={12} color="rgba(255,255,255,0.62)">{page === 'lyric' ? '歌词（点任意句跳转）' : '正在播放 · 黑胶模式'}</Text>
          <Text size={14} color="#ffffff" numberOfLines={1} style={{ fontWeight: '700' }}>{musicInfo.name || '未在播放'}</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={showMoreMenu} style={styles.topBtn} activeOpacity={0.7}>
          <Icon name="dots-vertical" color="#ffffff" rawSize={24} />
        </TouchableOpacity>
      </View>

      {page === 'vinyl' ? (
        <View style={styles.vinylBody}>
          {/* 黑胶 + 唱臂（点击唱片可切到歌词） */}
          <TouchableOpacity activeOpacity={0.92} onPress={() => setPage('lyric')} style={[styles.discArea, { height: discSize + 30 }]}>
            <View style={{ width: discSize, height: discSize }}>
              <TVVinylDisc
                pic={musicInfo.pic}
                size={discSize}
                labelSize={Math.round(discSize * 0.6)}
                isPlaying={isPlay}
                accentColor={dominant ?? undefined}
              />
              {musicInfo.pic ? <TVVinylTonearm discSize={discSize} isPlaying={isPlay} /> : null}
            </View>
          </TouchableOpacity>

          {/* 歌名 + 音质标 + 歌手 */}
          <View style={styles.infoBlock}>
            <View style={styles.titleRow}>
              <Text size={24} color="#ffffff" numberOfLines={1} style={styles.songName}>{musicInfo.name || '暂无播放歌曲'}</Text>
              {qualityBadge ? (
                <View style={styles.qualityBadge}>
                  <Text size={11} color="#FFD97D" style={styles.qualityText}>{qualityBadge.label}</Text>
                </View>
              ) : null}
            </View>
            <View style={styles.metaRow}>
              <Text size={15} color="rgba(255,255,255,0.72)" numberOfLines={1}>{musicInfo.singer || '未知歌手'}</Text>
              {sourceName ? <Text size={13} color="rgba(255,255,255,0.50)" numberOfLines={1}>{`  ·  ${sourceName}`}</Text> : null}
            </View>
          </View>

          {/* 3 行歌词区 */}
          <View style={styles.lyricSlot}>
            <VinylThreeLineLyric
              trackId={musicInfo.id ?? ''}
              parsedWordLines={parsedWordLines}
              isPlay={isPlay}
              playbackRate={playbackRate}
              onTapLine={() => setPage('lyric')}
            />
          </View>
        </View>
      ) : (
        <View style={styles.lyricFullBody}>
          <MobileFullLyricList trackId={musicInfo.id ?? ''} isPlay={isPlay} />
          <TouchableOpacity onPress={() => setPage('vinyl')} style={styles.backToVinylBtn} activeOpacity={0.85}>
            <Icon name="album" color="#ffffff" rawSize={18} />
            <Text size={13} color="#ffffff" style={{ marginLeft: 6 }}>返回黑胶</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* 底部常驻控制台（黑胶/全屏歌词两种模式共享，永不消失） */}
      <View style={[styles.dock, { marginBottom: 18 }]}>
        <MobileProgressBar />
        <View style={styles.mainBtns} nativeID={NAV_SHEAR_NATIVE_IDS.playDetail_player}>
          <TouchableOpacity onPress={handleTogglePlayMode} style={styles.sideBtn} activeOpacity={0.7}>
            <Icon name={getPlayModeIcon(playMode)} color="#ffffff" rawSize={25} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => { void playPrev() }} style={styles.skipBtn} activeOpacity={0.7}>
            <Icon name="prevMusic" color="#ffffff" rawSize={36} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => togglePlay()} style={styles.playBtn} activeOpacity={0.85}>
            <Icon name={isPlay ? 'pause' : 'play'} color="#0B101B" rawSize={36} style={{ marginLeft: isPlay ? 0 : 4 }} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => { void playNext() }} style={styles.skipBtn} activeOpacity={0.7}>
            <Icon name="nextMusic" color="#ffffff" rawSize={36} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => { void toggleLove() }} style={styles.sideBtn} activeOpacity={0.7}>
            <Text size={28} color={isLoved ? '#FF4D6D' : '#ffffff'} style={{ lineHeight: 32 }}>{isLoved ? '♥' : '♡'}</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.dockFooter}>
          <TouchableOpacity onPress={() => setQualityModalVisible(true)} style={styles.footerChip} activeOpacity={0.8}>
            <Text size={12} color="#FFD97D" style={{ fontWeight: '700' }}>{`音质 ${qualitySettingLabel}`}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setPage(p => p === 'lyric' ? 'vinyl' : 'lyric')} style={styles.footerChip} activeOpacity={0.8}>
            <Text size={12} color="#ffffff" style={{ fontWeight: '600' }}>{page === 'lyric' ? '黑胶唱片' : '全屏歌词'}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => timeoutRef.current?.show()} style={styles.footerChip} activeOpacity={0.8}>
            <Text size={12} color="#ffffff" style={{ fontWeight: '600' }}>{timeInfo.active ? '定时中' : '定时'}</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setQueueVisible(true)} style={styles.footerChip} activeOpacity={0.8}>
            <Text size={12} color="#ffffff" style={{ fontWeight: '600' }}>播放队列</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* 音质选择弹层 */}
      <Modal transparent visible={qualityModalVisible} animationType="fade" onRequestClose={() => setQualityModalVisible(false)}>
        <TouchableOpacity style={styles.qModalBg} activeOpacity={1} onPress={() => setQualityModalVisible(false)}>
          <View style={styles.qModalCard}>
            <Text size={17} color="#ffffff" style={styles.qModalTitle}>选择音质（选完立即重播当前曲）</Text>
            {([
              { q: '128k', name: '标准音质 128K（省流量）' },
              { q: '320k', name: '高品音质 320K' },
              { q: 'flac', name: '无损音质 FLAC' },
              { q: 'flac24bit', name: 'Hi-Res 24bit 母带' },
            ] as Array<{ q: LX.Quality, name: string }>).map(item => (
              <TouchableOpacity
                key={item.q}
                onPress={() => handleSelectQuality(item.q)}
                style={[styles.qOption, playQualitySetting === item.q && styles.qOptionActive]}
                activeOpacity={0.8}
              >
                <Text size={15} color={playQualitySetting === item.q ? '#FFD97D' : '#ffffff'} style={{ fontWeight: playQualitySetting === item.q ? '700' : '400' }}>
                  {item.name}
                </Text>
                {playQualitySetting === item.q ? <Text size={14} color="#FFD97D">✓</Text> : null}
              </TouchableOpacity>
            ))}
            <TouchableOpacity onPress={() => setQualityModalVisible(false)} style={styles.qCancelBtn}>
              <Text size={14} color="rgba(255,255,255,0.65)">取消</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      <MobilePlayerQueueModal visible={queueVisible} onClose={() => setQueueVisible(false)} />
      <TimeoutExitEditModal ref={timeoutRef} timeInfo={timeInfo} />
      <MusicAddModal ref={musicAddRef} />
      <DesktopLyricEnable ref={desktopLyricRef} />
    </View>
  )
})

const styles: Record<string, ViewStyle | TextStyle> = {
  root: { flex: 1, backgroundColor: '#0a0c14' },
  backdropImg: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
  backdropScrim: { flex: 1, backgroundColor: 'rgba(8,10,18,0.72)' },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, zIndex: 10 },
  topBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  topTitleWrap: { flex: 1, alignItems: 'center', paddingHorizontal: 8 },
  vinylBody: { flex: 1, paddingHorizontal: 22, justifyContent: 'space-evenly' },
  discArea: { alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  infoBlock: { alignItems: 'flex-start', marginTop: 4 },
  titleRow: { flexDirection: 'row', alignItems: 'center', width: '100%' },
  songName: { fontWeight: '800', flexShrink: 1 },
  qualityBadge: {
    marginLeft: 8,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 5,
    backgroundColor: 'rgba(245,196,81,0.18)',
    borderWidth: 1,
    borderColor: 'rgba(245,196,81,0.55)',
  },
  qualityText: { fontWeight: '800' },
  metaRow: { flexDirection: 'row', alignItems: 'center', marginTop: 6, maxWidth: '100%' },
  lyricSlot: { height: 108, justifyContent: 'center' },
  threeLineBox: { alignItems: 'center', justifyContent: 'center', paddingVertical: 4 },
  nearLyric: { marginVertical: 4, textAlign: 'center' },
  activeLyricWrap: { marginVertical: 4, alignItems: 'center', width: '100%' },
  activeLyricPlain: { marginVertical: 4, textAlign: 'center', fontWeight: '800' },
  lyricFullBody: { flex: 1, position: 'relative' },
  fullLineWrap: { paddingVertical: 11, alignItems: 'center' },
  fullLineText: { textAlign: 'center', lineHeight: 34 },
  fullLineTrans: { textAlign: 'center', marginTop: 4 },
  backToVinylBtn: {
    position: 'absolute',
    right: 18,
    top: 6,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  dock: {
    marginHorizontal: 14,
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 12,
    borderRadius: 28,
    backgroundColor: 'rgba(22,24,34,0.90)',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
  },
  mainBtns: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 8, paddingHorizontal: 2 },
  sideBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  skipBtn: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center' },
  playBtn: { width: 68, height: 68, borderRadius: 34, backgroundColor: '#ffffff', alignItems: 'center', justifyContent: 'center', elevation: 6 },
  dockFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.10)' },
  footerChip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.08)' },
  qModalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center', padding: 28 },
  qModalCard: { width: '100%', maxWidth: 360, backgroundColor: '#1b1e29', borderRadius: 22, padding: 20 },
  qModalTitle: { fontWeight: '700', marginBottom: 12 },
  qOption: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 14, paddingHorizontal: 12, borderRadius: 12 },
  qOptionActive: { backgroundColor: 'rgba(245,196,81,0.12)' },
  qCancelBtn: { alignItems: 'center', paddingTop: 12, paddingBottom: 4 },
}

export default MobilePlayer
