import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { TouchableOpacity, View, type TextStyle, type ViewStyle } from 'react-native'
import { navigations } from '@/navigation'
import PageContent from '@/components/PageContent'
import StatusBar from '@/components/common/StatusBar'
import { Icon } from '@/components/common/Icon'
import Text from '@/components/common/Text'
import { useTheme } from '@/store/theme/hook'
import { useStatusbarHeight } from '@/store/common/hook'
import commonState, { type InitState as CommonState } from '@/store/common/state'
import { setComponentId, setNavActiveId } from '@/core/common'
import { COMPONENT_IDS } from '@/config/constant'
import { useSettingValue } from '@/store/setting/hook'
import { usePlayerMusicInfo, useIsPlay } from '@/store/player/hook'
import Image from '@/components/common/Image'
import { togglePlay, playNext } from '@/core/player/player'
import { useKeyboard } from '@/utils/hooks'
import { useBackHandler } from '@/utils/hooks/useBackHandler'

import Search from '@/screens/Home/Views/Search'
import SongList from '@/screens/Home/Views/SongList'
import Leaderboard from '@/screens/Home/Views/Leaderboard'
import Mylist from '@/screens/Home/Views/Mylist'
import Setting from '@/screens/Home/Views/Setting'

interface TabDef {
  id: CommonState['navActiveId']
  label: string
  icon: React.ComponentProps<typeof Icon>['name']
}

const TABS: TabDef[] = [
  { id: 'nav_search', label: '搜索', icon: 'search-2' },
  { id: 'nav_songlist', label: '歌单', icon: 'album' },
  { id: 'nav_top', label: '排行', icon: 'leaderboard' },
  { id: 'nav_love', label: '我的歌单', icon: 'love' },
  { id: 'nav_setting', label: '设置', icon: 'setting' },
]

/** 底部常驻迷你播放条：封面/歌名进方案 D 播放页，右侧一键暂停与下一曲 */
const MobileMiniBar = memo(({ componentId }: { componentId: string }) => {
  const theme = useTheme()
  const musicInfo = usePlayerMusicInfo()
  const isPlay = useIsPlay()
  const { keyboardShown } = useKeyboard()
  const autoHidePlayBar = useSettingValue('common.autoHidePlayBar')

  if (autoHidePlayBar && keyboardShown) return null
  if (!musicInfo.id) return null

  const openPlayer = () => {
    navigations.pushPlayDetailScreen(componentId)
  }

  return (
    <View style={[styles.miniBar, { backgroundColor: theme['c-content-background'], borderTopColor: theme['c-border-background'] }]}>
      <TouchableOpacity activeOpacity={0.75} onPress={openPlayer} style={styles.miniLeft}>
        <View style={styles.miniCoverWrap}>
          <Image url={musicInfo.pic} preferredSize={140} style={styles.miniCover as any} />
        </View>
        <View style={styles.miniTextCol}>
          <Text numberOfLines={1} size={15} color={theme['c-font']} style={styles.miniTitle}>{musicInfo.name}</Text>
          <Text numberOfLines={1} size={12} color={theme['c-500']}>{musicInfo.singer || '未知歌手'}</Text>
        </View>
      </TouchableOpacity>
      <View style={styles.miniBtns}>
        <TouchableOpacity
          activeOpacity={0.6}
          onPress={() => togglePlay()}
          style={[styles.miniRoundBtn, { backgroundColor: theme['c-button-background'] }]}
        >
          <Icon name={isPlay ? 'pause' : 'play'} color={theme['c-button-font']} rawSize={22} style={{ marginLeft: isPlay ? 0 : 2 }} />
        </TouchableOpacity>
        <TouchableOpacity activeOpacity={0.6} onPress={() => { void playNext() }} style={styles.miniNextBtn}>
          <Icon name="nextMusic" color={theme['c-font']} rawSize={24} />
        </TouchableOpacity>
      </View>
    </View>
  )
})

const MobileHome = memo(({ componentId }: { componentId: string }) => {
  const theme = useTheme()
  const statusBarHeight = useStatusbarHeight()
  const initialTab = (TABS.find(t => t.id === commonState.navActiveId)?.id ?? 'nav_search')
  const [activeId, setActiveId] = useState<CommonState['navActiveId']>(initialTab)
  // 保活已访问过的 Tab，切换不重新拉取列表
  const [visited, setVisited] = useState<Record<string, boolean>>(() => ({ [initialTab]: true }))
  const activeRef = useRef(activeId)
  activeRef.current = activeId

  useEffect(() => {
    setComponentId(COMPONENT_IDS.home, componentId)
    // 确保 navActiveId 与首页壳同步（洛雪内部很多弹窗/列表通过它判断可见性）
    if (commonState.navActiveId !== initialTab) setNavActiveId(initialTab)
    const onNavChange = (id: CommonState['navActiveId']) => {
      // 外部（例如从设置页返回）修改了 navActiveId 时同步高亮底部 Tab
      if (TABS.some(t => t.id === id) && id !== activeRef.current) {
        activeRef.current = id
        setActiveId(id)
        setVisited(prev => prev[id] ? prev : { ...prev, [id]: true })
      }
    }
    global.state_event.on('navActiveIdUpdated', onNavChange)
    return () => {
      global.state_event.off('navActiveIdUpdated', onNavChange)
    }
  }, [componentId, initialTab])

  useBackHandler(useCallback(() => {
    if (activeRef.current !== 'nav_search') {
      activeRef.current = 'nav_search'
      setActiveId('nav_search')
      setVisited(prev => prev.nav_search ? prev : { ...prev, nav_search: true })
      setNavActiveId('nav_search')
      return true
    }
    return false
  }, []))

  const handleSelectTab = useCallback((id: CommonState['navActiveId']) => {
    if (id === activeRef.current) return
    activeRef.current = id
    setActiveId(id)
    setNavActiveId(id)
    setVisited(prev => prev[id] ? prev : { ...prev, [id]: true })
  }, [])

  const currentTabTitle = TABS.find(t => t.id === activeId)?.label ?? '搜索'

  return (
    <PageContent>
      <View style={styles.root}>
        <StatusBar />
        <View style={[styles.header, { height: 48 + statusBarHeight, paddingTop: statusBarHeight }]}>
          <Text size={20} style={styles.headerTitle} color={theme['c-font']}>{currentTabTitle}</Text>
          <View style={styles.headerRight} />
        </View>

        <View style={styles.body}>
          {visited.nav_search ? (
            <View style={[styles.tabPage, activeId !== 'nav_search' && styles.hiddenTab]} pointerEvents={activeId === 'nav_search' ? 'auto' : 'none'}>
              <Search />
            </View>
          ) : null}
          {visited.nav_songlist ? (
            <View style={[styles.tabPage, activeId !== 'nav_songlist' && styles.hiddenTab]} pointerEvents={activeId === 'nav_songlist' ? 'auto' : 'none'}>
              <SongList />
            </View>
          ) : null}
          {visited.nav_top ? (
            <View style={[styles.tabPage, activeId !== 'nav_top' && styles.hiddenTab]} pointerEvents={activeId === 'nav_top' ? 'auto' : 'none'}>
              <Leaderboard />
            </View>
          ) : null}
          {visited.nav_love ? (
            <View style={[styles.tabPage, activeId !== 'nav_love' && styles.hiddenTab]} pointerEvents={activeId === 'nav_love' ? 'auto' : 'none'}>
              <Mylist />
            </View>
          ) : null}
          {visited.nav_setting ? (
            <View style={[styles.tabPage, activeId !== 'nav_setting' && styles.hiddenTab]} pointerEvents={activeId === 'nav_setting' ? 'auto' : 'none'}>
              <Setting />
            </View>
          ) : null}
        </View>

        <MobileMiniBar componentId={componentId} />

        <View style={[styles.tabBar, { backgroundColor: theme['c-content-background'], borderTopColor: theme['c-border-background'] }]}>
          {TABS.map(tab => {
            const active = activeId === tab.id
            return (
              <TouchableOpacity
                key={tab.id}
                activeOpacity={0.7}
                onPress={() => handleSelectTab(tab.id)}
                style={styles.tabItem}
              >
                <Icon name={tab.icon} color={active ? theme['c-primary'] : theme['c-500']} rawSize={22} />
                <Text size={11} color={active ? theme['c-primary'] : theme['c-500']} style={styles.tabLabel}>{tab.label}</Text>
              </TouchableOpacity>
            )
          })}
        </View>
      </View>
    </PageContent>
  )
})

const styles: Record<string, ViewStyle | TextStyle> = {
  root: { flex: 1, flexDirection: 'column' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
  },
  headerTitle: { fontWeight: '800' },
  headerRight: { width: 40 },
  body: { flex: 1, minHeight: 0, position: 'relative' },
  tabPage: { flex: 1, width: '100%' },
  hiddenTab: { display: 'none' },
  miniBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 62,
    paddingHorizontal: 10,
    borderTopWidth: 0.5,
  },
  miniLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: 0,
  },
  miniCoverWrap: {
    width: 44,
    height: 44,
    borderRadius: 22,
    overflow: 'hidden',
    backgroundColor: 'rgba(120,120,120,0.2)',
  },
  miniCover: { width: 44, height: 44, borderRadius: 22 },
  miniTextCol: { flex: 1, marginLeft: 10, marginRight: 8 },
  miniTitle: { fontWeight: '700', marginBottom: 2 },
  miniBtns: { flexDirection: 'row', alignItems: 'center' },
  miniRoundBtn: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  miniNextBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginLeft: 2 },
  tabBar: {
    flexDirection: 'row',
    height: 58,
    borderTopWidth: 0.5,
    paddingBottom: 4,
  },
  tabItem: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingTop: 6 },
  tabLabel: { marginTop: 3, fontWeight: '600' },
}

export default MobileHome
