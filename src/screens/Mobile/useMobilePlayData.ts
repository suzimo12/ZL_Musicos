import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { getListMusics, addListMusics, removeListMusics } from '@/core/list'
import { getListMusicSync } from '@/utils/listManage'
import { playMusicInfoNow } from '@/core/player/player'
import { removeTempPlayList } from '@/core/player/tempPlayList'
import { LIST_IDS } from '@/config/constant'
import { usePlayerMusicInfo, usePlayMusicInfo, usePlayInfo, useTempPlayList } from '@/store/player/hook'
import { getPlayQuality } from '@/core/music/utils'
import { useSettingValue } from '@/store/setting/hook'
import { useTVPlayedQuality } from '@/core/tvPlaybackMeta'
import { inferLocalFileQuality, resolveTVQualityBadge } from '@/screens/TV/tvPlaybackMetaLogic'
import { resolvePlayerSourceLabel } from '@/screens/TV/tvPreferences'
import { useUserApiList } from '@/store/userApi/hook'

export interface QueueSnapshotItem {
  key: string
  listId: string
  index: number
  isTempPlay: boolean
  musicInfo: LX.Music.MusicInfo
}

/**
 * 读取当前真实播放队列：
 * - playAfter = 「稍后播放」队列（playerState.tempPlayList）
 * - mainList = 当前播放源列表（playerListId 对应列表，用 getListMusicSync 同步读内存）
 */
export const useCurrentPlayQueue = () => {
  const playInfo = usePlayInfo()
  const tempPlayList = useTempPlayList()
  const [mainList, setMainList] = useState<LX.Music.MusicInfo[]>(() => {
    return playInfo.playerListId ? (getListMusicSync(playInfo.playerListId) as LX.Music.MusicInfo[]) : []
  })

  useEffect(() => {
    const refresh = () => {
      const id = playInfo.playerListId
      setMainList(id ? (getListMusicSync(id) as LX.Music.MusicInfo[]).map(m => m) : [])
    }
    refresh()
    const onUpdate = (ids: string[]) => {
      if (!playInfo.playerListId || ids.includes(playInfo.playerListId)) refresh()
    }
    global.app_event.on('myListMusicUpdate', onUpdate)
    return () => {
      global.app_event.off('myListMusicUpdate', onUpdate)
    }
  }, [playInfo.playerListId, playInfo.playerPlayIndex])

  const playItem = useCallback((listId: string, index: number, isTempPlay: boolean, tempArrIdx?: number) => {
    if (isTempPlay) {
      if (tempArrIdx == null) return
      const item = tempPlayList[tempArrIdx]?.musicInfo
      if (!item) return
      removeTempPlayList(tempArrIdx)
      void playMusicInfoNow({ listId, musicInfo: item, isTempPlay: true })
      return
    }
    const list = getListMusicSync(listId) as LX.Music.MusicInfo[]
    const m = list[index]
    if (!m) return
    void playMusicInfoNow({ listId, musicInfo: m, isTempPlay: false })
  }, [tempPlayList])

  return {
    mainList,
    mainListId: playInfo.playerListId,
    playerPlayIndex: playInfo.playerPlayIndex,
    tempPlayList,
    playItem,
  }
}

/** 一键红心收藏状态与切换（使用 playMusicInfo 原始对象确保 meta 完整） */
export const useCurrentLove = () => {
  const musicInfo = usePlayerMusicInfo()
  const playMusicInfo = usePlayMusicInfo()
  const [loveIds, setLoveIds] = useState<Set<string>>(() => new Set())
  const busyRef = useRef(false)

  useEffect(() => {
    let alive = true
    const sync = async() => {
      try {
        const musics = await getListMusics(LIST_IDS.LOVE)
        if (alive) setLoveIds(new Set(musics.map(m => m.id)))
      } catch { /* ignore */ }
    }
    void sync()
    const onUpdate = (ids: string[]) => {
      if (Array.isArray(ids) && ids.includes(LIST_IDS.LOVE)) void sync()
    }
    global.app_event.on('myListMusicUpdate', onUpdate)
    return () => {
      alive = false
      global.app_event.off('myListMusicUpdate', onUpdate)
    }
  }, [])

  const isLoved = Boolean(musicInfo.id && loveIds.has(musicInfo.id))

  const toggleLove = useCallback(async() => {
    const trackId = musicInfo.id
    if (!trackId || busyRef.current) return
    busyRef.current = true
    try {
      const raw = playMusicInfo.musicInfo
      const candidate = raw ? ('progress' in raw ? raw.metadata.musicInfo : raw) : musicInfo
      const target = candidate as LX.Music.MusicInfo
      if (loveIds.has(trackId)) {
        await removeListMusics(LIST_IDS.LOVE, [trackId])
      } else if (target.meta) {
        await addListMusics(LIST_IDS.LOVE, [target], 'top')
      }
    } finally {
      busyRef.current = false
    }
  }, [loveIds, musicInfo, playMusicInfo])

  return { isLoved, toggleLove }
}

/** 音质徽标与音源名称 */
export const useMobileTrackMeta = () => {
  const musicInfo = usePlayerMusicInfo()
  const playMusicInfo = usePlayMusicInfo()
  const apiSource = useSettingValue('common.apiSource')
  const playQualitySetting = useSettingValue('player.playQuality')
  const userApiList = useUserApiList()
  const playedQuality = useTVPlayedQuality(musicInfo.id)
  const [apiReady, setApiReady] = useState(Boolean(global.lx?.qualityList && Object.keys(global.lx.qualityList).length > 0))

  useEffect(() => {
    const onApi = () => setApiReady(Boolean(global.lx?.qualityList && Object.keys(global.lx.qualityList).length > 0))
    global.state_event.on('apiSourceUpdated', onApi)
    return () => { global.state_event.off('apiSourceUpdated', onApi) }
  }, [])

  const currentTrackObj = useMemo(() => {
    const raw = playMusicInfo.musicInfo
    if (!raw) return null
    return ('progress' in raw ? raw.metadata.musicInfo : raw)
  }, [playMusicInfo.musicInfo])

  const qualityBadge = useMemo(() => {
    if (!musicInfo.id) return null
    let fallbackQuality: string | null = playQualitySetting
    try {
      if (currentTrackObj) {
        if (currentTrackObj.source === 'local') {
          fallbackQuality = inferLocalFileQuality(currentTrackObj.meta?.filePath)
        } else {
          fallbackQuality = apiReady ? getPlayQuality(playQualitySetting, currentTrackObj) : playQualitySetting
        }
      }
    } catch {
      fallbackQuality = playQualitySetting
    }
    return resolveTVQualityBadge(playedQuality, fallbackQuality)
  }, [apiReady, currentTrackObj, musicInfo.id, playQualitySetting, playedQuality])

  const musicSource = currentTrackObj && 'source' in currentTrackObj ? String(currentTrackObj.source) : null
  const sourceName = useMemo(
    () => resolvePlayerSourceLabel({ apiSource, musicSource, userApis: userApiList }),
    [apiSource, musicSource, userApiList],
  )

  return { qualityBadge, sourceName }
}
