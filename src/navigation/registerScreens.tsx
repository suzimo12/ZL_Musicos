// @flow

import { Navigation } from 'react-native-navigation'

import { Provider } from '@/store/Provider'
import TVRemoteFocusController from '@/components/TV/TVRemoteFocusController'
import TVKeepScreenOn from '@/components/TV/TVKeepScreenOn'
import { TVFocusScopeContext } from '@/components/TV/tvFocusManager'

import {
  HOME_SCREEN,
  PLAY_DETAIL_SCREEN,
  SONGLIST_DETAIL_SCREEN,
  COMMENT_SCREEN,
  VERSION_MODAL,
  PACT_MODAL,
  SYNC_MODE_MODAL,
  TV_HOME_SCREEN,
  TV_PLAYER_SCREEN,
  TV_SEARCH_SCREEN,
  TV_QUEUE_SCREEN,
  TV_HISTORY_SCREEN,
  TV_SETTINGS_SCREEN,
  TV_DETAIL_SCREEN,
  TV_MYLIST_SCREEN,
  TV_RENAME_SCREEN,
  TV_PREFERENCES_SCREEN,
  TV_SINGER_SCREEN,
} from './screenNames'

function WrappedComponent(Component: any, isTVScreen = false) {
  if (!isTVScreen) {
    return function injectMobile(props: Record<string, any>) {
      return (
        <Provider>
          <Component {...props} />
        </Provider>
      )
    }
  }
  return function inject(props: Record<string, any>) {
    const componentId = String(props.componentId ?? 'tv-root')
    return (
      <Provider>
        <TVFocusScopeContext.Provider value={componentId}>
          <TVRemoteFocusController componentId={componentId} />
          <TVKeepScreenOn />
          <Component {...props} />
        </TVFocusScopeContext.Provider>
      </Provider>
    )
  }
}

/**
 * 真正按页懒加载注册（避免经由 screens/index.ts 桶文件在冷启动首帧把全部 15 个页面与 3 个弹窗同步求值）：
 * RNN 仅在某个页面实际被推入导航栈时才会调用其 provider 工厂函数。
 */
const registerLazy = (screenName: string, loader: () => { default: any }, isTVScreen = false) => {
  let cached: any = null
  Navigation.registerComponent(screenName, () => {
    cached ??= WrappedComponent(loader().default, isTVScreen)
    return cached
  })
}

export default () => {
  /* eslint-disable @typescript-eslint/no-var-requires */
  registerLazy(HOME_SCREEN, () => require('@/screens/Mobile'))
  registerLazy(PLAY_DETAIL_SCREEN, () => require('@/screens/MobilePlayer'))
  registerLazy(SONGLIST_DETAIL_SCREEN, () => require('@/screens/SonglistDetail'))
  registerLazy(COMMENT_SCREEN, () => require('@/screens/Comment'))
  registerLazy(VERSION_MODAL, () => require('./components/VersionModal'))
  registerLazy(PACT_MODAL, () => require('./components/PactModal'))
  registerLazy(SYNC_MODE_MODAL, () => require('./components/SyncModeModal'))
  registerLazy(TV_HOME_SCREEN, () => require('@/screens/TV/Home'), true)
  registerLazy(TV_PLAYER_SCREEN, () => require('@/screens/TV/Player'), true)
  registerLazy(TV_SEARCH_SCREEN, () => require('@/screens/TV/Search'), true)
  registerLazy(TV_QUEUE_SCREEN, () => require('@/screens/TV/Queue'), true)
  registerLazy(TV_HISTORY_SCREEN, () => require('@/screens/TV/History'), true)
  registerLazy(TV_SETTINGS_SCREEN, () => require('@/screens/TV/Settings'), true)
  registerLazy(TV_DETAIL_SCREEN, () => require('@/screens/TV/Detail'), true)
  registerLazy(TV_MYLIST_SCREEN, () => require('@/screens/TV/MyList'), true)
  registerLazy(TV_RENAME_SCREEN, () => require('@/screens/TV/Rename'), true)
  registerLazy(TV_PREFERENCES_SCREEN, () => require('@/screens/TV/Preferences'), true)
  registerLazy(TV_SINGER_SCREEN, () => require('@/screens/TV/Singer'), true)
  /* eslint-enable @typescript-eslint/no-var-requires */

  console.info('All screens have been registered (lazy)...')
}
