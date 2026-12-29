import { test, eq, ok } from './harness'
import {
  createMediaKeyDeduper,
  parseCustomMediaKeyMap,
  resolveActionFromKeyCode,
  serializeCustomMediaKeyMap,
} from '../src/screens/TV/mediaKeyLogic'

test('方控标准媒体键码识别：85播放暂停/87下一首/88上一首/89快退=上一首/90快进=下一首', () => {
  eq(resolveActionFromKeyCode(85), 'toggle')
  eq(resolveActionFromKeyCode(87), 'next')
  eq(resolveActionFromKeyCode(88), 'previous')
  eq(resolveActionFromKeyCode(90), 'next')
  eq(resolveActionFromKeyCode(89), 'previous')
  eq(resolveActionFromKeyCode(126), 'play')
  eq(resolveActionFromKeyCode(127), 'pause')
  eq(resolveActionFromKeyCode(99999), null)
})

test('方控去重：车机只发 DOWN 时立即触发；DOWN+UP 同一次按键只触发一次', () => {
  const d = createMediaKeyDeduper()
  eq(d.push({ eventType: 'next', eventKeyAction: 0, repeatCount: 0, keyCode: 87, nowMs: 1000 }), 'next')
  // 随后的 UP 不触发
  eq(d.push({ eventType: 'next', eventKeyAction: 1, repeatCount: 0, keyCode: 87, nowMs: 1120 }), null)
  // 1.2s 后再次按下正常触发
  eq(d.push({ eventType: 'next', eventKeyAction: 0, repeatCount: 0, keyCode: 87, nowMs: 2300 }), 'next')
  eq(d.push({ eventType: 'next', eventKeyAction: 1, repeatCount: 0, keyCode: 87, nowMs: 2400 }), null)
})

test('方控去重：双通道到达（Activity 直发 + MediaSession 后台回调）350ms 内只执行一次', () => {
  const d = createMediaKeyDeduper()
  eq(d.push({ eventType: 'next', eventKeyAction: 0, repeatCount: 0, keyCode: 87, nowMs: 1000 }), 'next')
  // 150ms 后 MediaSession 后台回调到达（eventKeyAction=-1 或 UP）
  eq(d.push({ eventType: 'next', eventKeyAction: 1, repeatCount: 0, keyCode: 87, nowMs: 1150 }), null)
  eq(d.push({ eventType: 'next', eventKeyAction: -1, repeatCount: 0, nowMs: 1150 }), null)
  // 长按连发 repeatCount>0 全部忽略
  eq(d.push({ eventType: 'next', eventKeyAction: 0, repeatCount: 1, keyCode: 87, nowMs: 1400 }), null)
  eq(d.push({ eventType: 'next', eventKeyAction: 0, repeatCount: 2, keyCode: 87, nowMs: 1450 }), null)
})

test('方控去重：不同动作不受同动作去重误伤（按暂停后立刻按下一首）', () => {
  const d = createMediaKeyDeduper()
  eq(d.push({ eventType: 'playPause', eventKeyAction: 0, repeatCount: 0, keyCode: 85, nowMs: 1000 }), 'toggle')
  eq(d.push({ eventType: 'next', eventKeyAction: 0, repeatCount: 0, keyCode: 87, nowMs: 1080 }), 'next')
  // 若 UP 紧随 playPause DOWN，不应再次 toggle
  eq(d.push({ eventType: 'playPause', eventKeyAction: 1, repeatCount: 0, keyCode: 85, nowMs: 1100 }), null)
})

test('自定义方控键码学习：JSON 解析安全容错、自定义覆盖默认映射', () => {
  eq(Object.keys(parseCustomMediaKeyMap('')).length, 0)
  eq(Object.keys(parseCustomMediaKeyMap('not json')).length, 0)
  const custom = parseCustomMediaKeyMap('{"289": "next", "268": "previous", "bad": "toggle", "300": "invalid"}')
  eq(custom[289], 'next')
  eq(custom[268], 'previous')
  eq(Object.keys(custom).length, 2)
  eq(resolveActionFromKeyCode(289, custom), 'next')
  eq(resolveActionFromKeyCode(87, { 87: 'previous' }), 'previous')

  const d = createMediaKeyDeduper()
  eq(d.push({ eventType: 'unhandled', eventKeyAction: 0, repeatCount: 0, keyCode: 289, nowMs: 5000, customMap: custom }), 'next')
  eq(d.push({ eventType: 'unhandled', eventKeyAction: 1, repeatCount: 0, keyCode: 289, nowMs: 5060, customMap: custom }), null)
  ok(serializeCustomMediaKeyMap(custom).includes('289'))
})

test('方控去重：纯 UP 设备（只发松开事件的方控模块）连续按两次也能正常触发两次', () => {
  const d = createMediaKeyDeduper()
  eq(d.push({ eventType: 'playPause', eventKeyAction: 1, repeatCount: 0, keyCode: 85, nowMs: 1000 }), 'toggle')
  // 400ms 后第二次只发 UP（不应被 UP 拦截规则吞掉，也不被 350ms 去重吞掉）
  eq(d.push({ eventType: 'playPause', eventKeyAction: 1, repeatCount: 0, keyCode: 85, nowMs: 1400 }), 'toggle')
})

test('方控防呆：方向/OK/返回/音量键不能被学习绑定，脏配置中的导航键码自动忽略', () => {
  const dirty = parseCustomMediaKeyMap('{"21": "next", "4": "toggle", "300": "next"}')
  eq(Object.keys(dirty), ['300'])
  eq(resolveActionFromKeyCode(21, dirty), null)
})
