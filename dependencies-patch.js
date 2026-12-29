// 修补依赖源码以使构建的依赖恢复正常工作（CI `npm ci` 通过 package.json postinstall 自动执行，幂等）

const fs = require('node:fs')
const path = require('node:path')

const rootPath = path.join(__dirname, './')

const patchs = [
  // ── 方控 / 车载媒体键修复（博越 L 等银河 OS 车机实测根因） ──────────────────────
  // 1) TrackPlayer 的 MediaSession 默认 flags 被 setFlags(FLAG_HANDLES_QUEUE_COMMANDS) 覆盖，
  //    部分 Android 版本/车机因此不派发媒体键或 transport controls，这里显式补齐三个标准 flag。
  [
    path.join(rootPath, 'node_modules/react-native-track-player/android/src/main/java/com/guichaguri/trackplayer/service/metadata/MetadataManager.java'),
    'session.setFlags(MediaSessionCompat.FLAG_HANDLES_QUEUE_COMMANDS);',
    'session.setFlags(MediaSessionCompat.FLAG_HANDLES_MEDIA_BUTTONS | MediaSessionCompat.FLAG_HANDLES_TRANSPORT_CONTROLS | MediaSessionCompat.FLAG_HANDLES_QUEUE_COMMANDS);',
  ],
  // 2) PlaybackState actions 补上 ACTION_PLAY_PAUSE：车机媒体中心按 KEYCODE_MEDIA_PLAY_PAUSE 时，
  //    MediaSession 要求 actions 包含 PLAY_PAUSE（或 PLAY|PAUSE 组合判断）才调用 onPlay/onPause。
  [
    path.join(rootPath, 'node_modules/react-native-track-player/android/src/main/java/com/guichaguri/trackplayer/service/metadata/MetadataManager.java'),
    'pb.setActions(actions);',
    'pb.setActions(actions | PlaybackStateCompat.ACTION_PLAY_PAUSE);',
  ],
  // 3) ButtonEvents 默认未重写 onMediaButtonEvent，Android >= 8.1 下 PLAY_PAUSE 被 base 类直接返回 false（视为双击等待）
  //    而丢键。这里显式分发 KEYCODE_* 到播放/暂停/上一曲/下一曲（REWIND/FAST_FORWARD 在方控上按切歌处理，
  //    STOP 改发 PAUSE 而不是关闭整个 App），并立即返回 true 消除 300ms 双击延迟。
  [
    path.join(rootPath, 'node_modules/react-native-track-player/android/src/main/java/com/guichaguri/trackplayer/service/metadata/ButtonEvents.java'),
    '    @Override\n    public void onPlay() {',
    `    @Override
    public boolean onMediaButtonEvent(android.content.Intent mediaButtonEvent) {
        if (mediaButtonEvent == null) return super.onMediaButtonEvent(null);
        android.view.KeyEvent ke = mediaButtonEvent.getParcelableExtra(android.content.Intent.EXTRA_KEY_EVENT);
        if (ke != null && ke.getAction() == android.view.KeyEvent.ACTION_DOWN && ke.getRepeatCount() == 0) {
            switch (ke.getKeyCode()) {
                case android.view.KeyEvent.KEYCODE_MEDIA_PLAY:
                    service.emit(MusicEvents.BUTTON_PLAY, null);
                    return true;
                case android.view.KeyEvent.KEYCODE_MEDIA_PAUSE:
                case android.view.KeyEvent.KEYCODE_MEDIA_STOP:
                    service.emit(MusicEvents.BUTTON_PAUSE, null);
                    return true;
                case android.view.KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
                case android.view.KeyEvent.KEYCODE_HEADSETHOOK:
                    service.emit("remote-toggle", null);
                    return true;
                case android.view.KeyEvent.KEYCODE_MEDIA_NEXT:
                case android.view.KeyEvent.KEYCODE_MEDIA_FAST_FORWARD:
                    service.emit(MusicEvents.BUTTON_SKIP_NEXT, null);
                    return true;
                case android.view.KeyEvent.KEYCODE_MEDIA_PREVIOUS:
                case android.view.KeyEvent.KEYCODE_MEDIA_REWIND:
                    service.emit(MusicEvents.BUTTON_SKIP_PREVIOUS, null);
                    return true;
                default:
                    break;
            }
        }
        return super.onMediaButtonEvent(mediaButtonEvent);
    }

    @Override
    public void onPlay() {`,
  ],
  // 4) MusicService.onStartCommand 收到非 ACTION_MEDIA_BUTTON 的启动 Intent 时会无条件 new MusicManager(this)，
  //    可能重置正在播放的播放器。改为仅首次创建（幂等保护）。
  [
    path.join(rootPath, 'node_modules/react-native-track-player/android/src/main/java/com/guichaguri/trackplayer/service/MusicService.java'),
    '        manager = new MusicManager(this);\n        handler = new Handler();',
    '        if (manager == null) {\n            manager = new MusicManager(this);\n        }\n        if (handler == null) {\n            handler = new Handler();\n        }',
  ],
]

;(async() => {
  for (const [filePath, fromStr, toStr] of patchs) {
    const relPath = filePath.replace(rootPath, '')
    try {
      const file = (await fs.promises.readFile(filePath)).toString()
      if (file.includes(toStr)) {
        console.log(`Already patched ${relPath}`)
        continue
      }
      if (!file.includes(fromStr)) {
        console.warn(`Patch target snippet not found in ${relPath} (skip)`)
        continue
      }
      console.log(`Patching ${relPath}`)
      await fs.promises.writeFile(filePath, file.replace(fromStr, toStr))
    } catch (err) {
      console.error(`Patch ${relPath} failed: ${err.message}`)
    }
  }
  console.log('\nDependencies patch finished.\n')
})()
