import { initSetting, showPactModal } from '@/core/common'
import registerPlaybackService from '@/plugins/player/service'
import { startMediaKeyController } from '@/core/mediaKeyController'
import initTheme from './theme'
import initI18n from './i18n'
import initUserApi from './userApi'
import initPlayer from './player'
import dataInit from './dataInit'
import initSync from './sync'
import initCommonState from './common'
import { initDeeplink } from './deeplink'
import { setApiSource } from '@/core/apiSource'
import commonActions from '@/store/common/action'
import settingState from '@/store/setting/state'
import { checkUpdate } from '@/core/version'
import { bootLog } from '@/utils/bootLog'
import { cheatTip } from '@/utils/tools'
import { getCachedIsTV } from '@/utils/tvMode'
import { ensureTVPresetUserApi } from '@/core/tvPresetUserApi'
import { state as userApiState } from '@/store/userApi/state'
import { TV_PRESET_USER_API_CANDIDATES } from '@/config/tvPresetUserApi'
import apiSourceInfo from '@/utils/musicSdk/api-source-info'
import { resolveTVStartupApiSource } from '@/screens/TV/tvPreferences'
import { debugLog, syncBootSplashPrefs } from '@/utils/nativeModules/utils'

let isFirstPush = true
const handlePushedHomeScreen = async() => {
  const isTVMode = getCachedIsTV()

  if (!isTVMode) await cheatTip()

  if (settingState.setting['common.isAgreePact'] || isTVMode) {
    if (isFirstPush) {
      isFirstPush = false
      if (!isTVMode) void checkUpdate()
      void initDeeplink()
    }
  } else {
    if (isFirstPush) isFirstPush = false
    showPactModal()
  }
}

let isInited = false
export default async() => {
  if (isInited) return handlePushedHomeScreen
  bootLog('Initing...')
  commonActions.setFontSize(global.lx.fontSize)
  bootLog('Font size changed.')
  const setting = await initSetting()
  bootLog('Setting inited.')
  startMediaKeyController()
  if (getCachedIsTV()) {
    syncBootSplashPrefs(
      Boolean(setting['tv.bootAnimation']),
      setting['tv.themeMode'] || '',
      Boolean(setting['tv.playerLightTheme']),
    )
  }
  // console.log(setting)

  await Promise.all([
    initTheme(setting),
    initI18n(setting),
  ])
  bootLog('Theme & I18n inited.')

  registerPlaybackService()
  bootLog('Playback Service Registered.')

  // 并行启动音源 QuickJS 预热、播放器恢复、歌单数据与公共状态初始化，缩短冷启动关键路径
  const initApiTask = (async() => {
    await initUserApi(setting)
    bootLog('User Api inited.')

    if (getCachedIsTV()) {
      const startupDecision = resolveTVStartupApiSource({
        rememberLastSource: Boolean(setting['tv.rememberLastSource']),
        savedApiSource: setting['common.apiSource'],
        userApiIds: userApiState.list.map(item => item.id),
        presetIds: TV_PRESET_USER_API_CANDIDATES.map(item => item.id),
        removedSources: setting['common.tvRemovedSources'] ?? [],
        builtinIds: apiSourceInfo.filter(item => !item.disabled).map(item => item.id),
      })
      if (startupDecision.mode === 'saved') {
        debugLog(`[音源] 启动恢复上次音源: ${startupDecision.apiId}`)
        setApiSource(startupDecision.apiId)
        bootLog(`TV restored last Api: ${startupDecision.apiId}`)
      } else {
        await ensureTVPresetUserApi()
        bootLog('TV preset User Api ensured.')
      }
    } else {
      // 手机版：优先恢复上次音源（自定义脚本或预置源）；首次安装或音源已失效则自动加载内置预置源，开箱即听
      const savedApi = setting['common.apiSource']
      const validSaved = savedApi && (
        userApiState.list.some(item => item.id === savedApi) ||
        TV_PRESET_USER_API_CANDIDATES.some(item => item.id === savedApi) ||
        apiSourceInfo.some(item => item.id === savedApi && !item.disabled)
      )
      if (validSaved) {
        debugLog(`[音源] 手机启动恢复上次音源: ${savedApi}`)
        setApiSource(savedApi)
      } else {
        await ensureTVPresetUserApi()
        bootLog('Mobile preset User Api ensured.')
      }
      debugLog('Api inited.')
    }
  })()

  await Promise.all([
    initApiTask,
    initPlayer(setting).then(() => { bootLog('Player inited.') }),
    dataInit(setting).then(() => { bootLog('Data inited.') }),
    initCommonState(setting).then(() => { bootLog('Common State inited.') }),
  ])

  void initSync(setting)
  bootLog('Sync inited.')

  // syncSetting()

  isInited ||= true

  return handlePushedHomeScreen
}
