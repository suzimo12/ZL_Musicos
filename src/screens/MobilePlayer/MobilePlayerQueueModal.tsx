import { memo, useMemo } from 'react'
import { FlatList, Modal, TouchableOpacity, TouchableWithoutFeedback, View } from 'react-native'
import Text from '@/components/common/Text'
import { Icon } from '@/components/common/Icon'
import { useCurrentPlayQueue } from '../Mobile/useMobilePlayData'

interface Props {
  visible: boolean
  onClose: () => void
}

export const MobilePlayerQueueModal = memo(({ visible, onClose }: Props) => {
  const { mainList, mainListId, playerPlayIndex, tempPlayList, playItem } = useCurrentPlayQueue()

  const rows = useMemo(() => {
    const out: Array<{
      key: string
      title: string
      singer: string
      active: boolean
      onPress: () => void
    }> = []
    // 稍后播放优先展示（播放顺序在下一首优先）
    tempPlayList.forEach((t, i) => {
      const raw = t.musicInfo
      const m = 'metadata' in raw ? raw.metadata.musicInfo : raw
      const name = 'name' in m ? m.name : (m as { title?: string }).title ?? '未知曲目'
      const singer = 'singer' in m ? (m.singer ?? '') : ((m as { artist?: string }).artist ?? '')
      out.push({
        key: `temp_${m.id}_${i}`,
        title: name,
        singer: `${singer} · 稍后播放`,
        active: false,
        onPress: () => { playItem(t.listId || '', i, true, i); onClose() },
      })
    })
    mainList.forEach((m, idx) => {
      const isActive = idx === playerPlayIndex && Boolean(mainListId)
      out.push({
        key: `m_${m.id}_${idx}`,
        title: m.name,
        singer: m.singer || '',
        active: isActive,
        onPress: () => { playItem(mainListId!, idx, false); onClose() },
      })
    })
    return out
  }, [mainList, mainListId, onClose, playItem, playerPlayIndex, tempPlayList])

  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onClose}>
      <TouchableWithoutFeedback onPress={onClose}>
        <View style={styles.backdrop}>
          <TouchableWithoutFeedback>
            <View style={styles.sheet}>
              <View style={styles.header}>
                <Text size={16} color="#ffffff" style={{ fontWeight: '700' }}>播放队列（{mainList.length + tempPlayList.length} 首）</Text>
                <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
                  <Icon name="close" color="#ffffff" rawSize={22} />
                </TouchableOpacity>
              </View>
              {rows.length === 0 ? (
                <View style={styles.empty}>
                  <Text size={14} color="rgba(255,255,255,0.55)">播放队列暂无歌曲，去搜索或歌单添加吧</Text>
                </View>
              ) : (
                <FlatList
                  data={rows}
                  keyExtractor={item => item.key}
                  initialScrollIndex={Math.max(0, rows.findIndex(r => r.active) - 2)}
                  getItemLayout={(_, index) => ({ length: 58, offset: 58 * index, index })}
                  renderItem={({ item }) => (
                    <TouchableOpacity onPress={item.onPress} style={styles.row} activeOpacity={0.7}>
                      <View style={[styles.dot, item.active && { backgroundColor: '#f5c672' }]} />
                      <View style={{ flex: 1, marginLeft: 10 }}>
                        <Text size={15} color={item.active ? '#f5c672' : '#ffffff'} numberOfLines={1} style={item.active ? { fontWeight: '700' } : undefined}>{item.title}</Text>
                        <Text size={12} color="rgba(255,255,255,0.52)" numberOfLines={1}>{item.singer}</Text>
                      </View>
                      {item.active ? <Text size={12} color="#f5c672">播放中</Text> : null}
                    </TouchableOpacity>
                  )}
                />
              )}
            </View>
          </TouchableWithoutFeedback>
        </View>
      </TouchableWithoutFeedback>
    </Modal>
  )
})

const styles = {
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'flex-end' as const },
  sheet: {
    height: '62%' as const,
    backgroundColor: '#181a24',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 12,
  },
  header: { flexDirection: 'row' as const, alignItems: 'center' as const, justifyContent: 'space-between' as const, paddingHorizontal: 20, paddingBottom: 10 },
  closeBtn: { width: 40, height: 40, alignItems: 'center' as const, justifyContent: 'center' as const },
  empty: { padding: 40, alignItems: 'center' as const },
  row: { flexDirection: 'row' as const, alignItems: 'center' as const, height: 58, paddingHorizontal: 20 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.25)' },
}
