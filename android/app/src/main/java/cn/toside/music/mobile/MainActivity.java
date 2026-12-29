package cn.toside.music.mobile;

import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.os.Build;
import android.os.Bundle;
import android.view.KeyEvent;
import android.view.ViewGroup;
import android.widget.FrameLayout;

import com.reactnativenavigation.NavigationActivity;

import java.lang.ref.WeakReference;
import java.util.HashSet;
import java.util.Set;

import cn.toside.music.mobile.utils.LanImportServer;
import cn.toside.music.mobile.utils.UtilsEvent;

public class MainActivity extends NavigationActivity {
  private static WeakReference<MainActivity> currentActivityRef;

  /**
   * 系统输入法（IME）激活期间放行标志（Issue #21）：
   * TV 构建下默认全量截获方向/OK/返回键交 JS 焦点引擎；
   * 当用户开启「搜索框调用电视自带输入法」并呼出软键盘时置 true，
   * 把按键交还 Android 系统供输入法选字/上屏/返回收起，收起或页面退后台即刻复位。
   */
  private static volatile boolean imePassthrough = false;
  // 记录在 !imePassthrough 下刚被消费的按键 DOWN，防止开启放行后同一按键的孤儿 repeat/UP 漏进 ReactEditText/IME
  private long swallowedDownTime = -1;
  private int swallowedKeyCode = KeyEvent.KEYCODE_UNKNOWN;

  private TVSplashOverlayView splashOverlay;
  private boolean homeReady = false;
  // 主动退出应用时置 true：待 MainActivity 完整走完 onPause -> onStop -> onDestroy 交回系统桌面后再结束空进程，
  // 杜绝 Sony Bravia / Android TV 将前台硬杀误判为崩溃并自动重启应用（Issue #29）
  private static volatile boolean pendingProcessExit = false;

  /** 用户在「方控按键学习」中绑定的自定义按键码集合：命中后在 Activity 直接消费并广播给 JS 全局媒体键控制器 */
  private static volatile Set<Integer> customMediaKeyCodes = new HashSet<>();
  private static long lastUnknownKeyLogAt = 0L;
  private static int lastUnknownKeyCode = -1;

  public static void setCustomMediaKeyCodes(int[] codes) {
    Set<Integer> next = new HashSet<>();
    if (codes != null) {
      for (int c : codes) next.add(c);
    }
    customMediaKeyCodes = next;
  }

  public static boolean isImePassthrough() {
    return imePassthrough;
  }

  public static void setImePassthrough(boolean enabled) {
    imePassthrough = enabled;
  }

  public static void requestCleanProcessExit() {
    pendingProcessExit = true;
  }

  public static void markHomeReadyFromJS() {
    MainActivity activity = currentActivityRef == null ? null : currentActivityRef.get();
    if (activity == null) return;
    activity.runOnUiThread(() -> {
      activity.homeReady = true;
      if (activity.splashOverlay != null) {
        activity.splashOverlay.markHomeReady();
      }
    });
  }

  public static void previewBootAnimationFromJS(boolean isLight) {
    MainActivity activity = currentActivityRef == null ? null : currentActivityRef.get();
    if (activity == null) return;
    activity.runOnUiThread(() -> activity.attachSplashOverlay(isLight, true));
  }

  @Override
  protected void onCreate(Bundle savedInstanceState) {
    pendingProcessExit = false;
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      try {
        getSplashScreen().setOnExitAnimationListener(splashScreenView -> splashScreenView.remove());
      } catch (Throwable ignored) {}
    }
    super.onCreate(savedInstanceState);
    currentActivityRef = new WeakReference<>(this);
    boolean isLight = TVSplashPrefs.resolveIsLightTheme(this);
    if (getWindow() != null) {
      getWindow().setBackgroundDrawable(new ColorDrawable(
        isLight ? Color.rgb(245, 247, 252) : Color.rgb(7, 9, 17)
      ));
    }
    if (BuildConfig.IS_TV_BUILD && savedInstanceState == null && TVSplashPrefs.isEnabled(this)) {
      attachSplashOverlay(isLight, false);
    }
  }

  private void attachSplashOverlay(boolean isLight, boolean isPreview) {
    ViewGroup decor = (ViewGroup) getWindow().getDecorView();
    if (decor == null) return;
    if (splashOverlay != null) {
      ViewGroup parent = (ViewGroup) splashOverlay.getParent();
      if (parent != null) parent.removeView(splashOverlay);
      splashOverlay = null;
    }
    final TVSplashOverlayView[] holder = new TVSplashOverlayView[1];
    TVSplashOverlayView overlay = new TVSplashOverlayView(this, isLight, isPreview, () -> {
      if (splashOverlay == holder[0]) {
        splashOverlay = null;
      }
    });
    holder[0] = overlay;
    if (homeReady) {
      overlay.markHomeReady();
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
      overlay.setElevation(1000f);
    }
    FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(
      ViewGroup.LayoutParams.MATCH_PARENT,
      ViewGroup.LayoutParams.MATCH_PARENT
    );
    decor.addView(overlay, lp);
    splashOverlay = overlay;
    overlay.start();
  }

  @Override
  protected void onDestroy() {
    boolean shouldKillProcess = pendingProcessExit;
    pendingProcessExit = false;
    if (splashOverlay != null) {
      ViewGroup parent = (ViewGroup) splashOverlay.getParent();
      if (parent != null) parent.removeView(splashOverlay);
      splashOverlay = null;
    }
    if (currentActivityRef != null && currentActivityRef.get() == this) {
      currentActivityRef.clear();
    }
    super.onDestroy();
    if (shouldKillProcess) {
      new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(() -> {
        android.os.Process.killProcess(android.os.Process.myPid());
        System.exit(0);
      }, 150);
    }
  }

  @Override
  protected void onStop() {
    super.onStop();
    // 应用退后台时兜底复位，杜绝异常退出导致返回 App 后遥控器失灵
    imePassthrough = false;
    swallowedDownTime = -1;
    swallowedKeyCode = KeyEvent.KEYCODE_UNKNOWN;
  }

  @Override
  public boolean dispatchKeyEvent(KeyEvent event) {
    if (splashOverlay != null) {
      int code = event.getKeyCode();
      if (splashOverlay.isPreviewMode()
        && event.getAction() == KeyEvent.ACTION_UP
        && splashOverlay.canDismissPreviewNow()
        && (code == KeyEvent.KEYCODE_BACK
          || code == KeyEvent.KEYCODE_DPAD_CENTER
          || code == KeyEvent.KEYCODE_ENTER)) {
        splashOverlay.dismissImmediately();
      }
      return true;
    }
    if (BuildConfig.IS_TV_BUILD && imePassthrough) {
      int code = event.getKeyCode();
      // 1) 吞掉开启放行那一瞬间尚未松手的同一按键 repeat/UP（防止 KEYCODE_ENTER 的 UP 直接触发 ReactEditText.hideSoftKeyboard）
      if (swallowedKeyCode != KeyEvent.KEYCODE_UNKNOWN && code == swallowedKeyCode && event.getDownTime() == swallowedDownTime) {
        if (event.getAction() == KeyEvent.ACTION_UP) {
          swallowedDownTime = -1;
          swallowedKeyCode = KeyEvent.KEYCODE_UNKNOWN;
        }
        return true;
      }
      // 2) Android 会先把 BACK 交给 ImeInputStage（输入法窗口）；能落到 Activity.dispatchKeyEvent 说明输入法未消费
      //    （软键盘已关/悬浮输入法/无输入法）→ 拦截 BACK 退出 IME 放行态并通知 JS blur，不再穿透 pop 整个搜索页
      if (code == KeyEvent.KEYCODE_BACK) {
        if (event.getAction() == KeyEvent.ACTION_UP) {
          imePassthrough = false;
          UtilsEvent.sendImeExit();
        }
        return true;
      }
      return super.dispatchKeyEvent(event);
    }

    int keyCode = event.getKeyCode();
    boolean isCustomMediaKey = customMediaKeyCodes.contains(keyCode);
    boolean isTVRemoteEvent = dispatchTVRemoteEvent(event);

    if (isCustomMediaKey) {
      UtilsEvent.sendCustomKeyEvent(keyCode, event.getAction(), event.getRepeatCount(), true);
      return true;
    }

    // 媒体键（含方控上下曲/播放暂停/快进快退）在前台统一由 JS 全局媒体键控制器处理并消费：
    // 若不 return true，事件会继续冒泡给系统 MediaSession（TrackPlayer），造成「JS 暂停 + MediaSession 播放」
    // 互相抵消（双触发）。历史实现 isHandledTVRemoteKey 漏掉了媒体键导致此问题。
    if (isTVRemoteEvent && isMediaRemoteKey(keyCode)) {
      return true;
    }

    // 非标准导航类的 OEM 私有按键：节流记录到运行日志，并转发给 JS 供「方控按键学习」捕获
    if (!isTVRemoteEvent && !isNavigationLikeKey(keyCode)) {
      if (event.getAction() == KeyEvent.ACTION_DOWN) {
        long now = System.currentTimeMillis();
        if (keyCode != lastUnknownKeyCode || now - lastUnknownKeyLogAt > 1200) {
          lastUnknownKeyLogAt = now;
          lastUnknownKeyCode = keyCode;
          LanImportServer.addLog("[Native] 捕获按键 keyCode=" + keyCode);
        }
        UtilsEvent.sendCustomKeyEvent(keyCode, event.getAction(), event.getRepeatCount(), false);
      }
      if (isCustomHandledCandidate(keyCode)) {
        return true;
      }
    }

    if (BuildConfig.IS_TV_BUILD && isTVRemoteEvent && isHandledTVRemoteKey(keyCode)) {
      if (event.getAction() == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0) {
        swallowedDownTime = event.getDownTime();
        swallowedKeyCode = event.getKeyCode();
      } else if (event.getAction() == KeyEvent.ACTION_UP && keyCode == swallowedKeyCode && event.getDownTime() == swallowedDownTime) {
        swallowedDownTime = -1;
        swallowedKeyCode = KeyEvent.KEYCODE_UNKNOWN;
      }
      return true;
    }
    return super.dispatchKeyEvent(event);
  }

  private boolean isNavigationLikeKey(int keyCode) {
    return isHandledTVRemoteKey(keyCode)
      || (keyCode >= KeyEvent.KEYCODE_0 && keyCode <= KeyEvent.KEYCODE_9)
      || keyCode == KeyEvent.KEYCODE_VOLUME_UP
      || keyCode == KeyEvent.KEYCODE_VOLUME_DOWN
      || keyCode == KeyEvent.KEYCODE_VOLUME_MUTE
      || keyCode == KeyEvent.KEYCODE_HOME
      || keyCode == KeyEvent.KEYCODE_APP_SWITCH
      || keyCode == KeyEvent.KEYCODE_POWER;
  }

  private boolean isCustomHandledCandidate(int keyCode) {
    // 媒体扩展键、功能键等不触发原生文本框输入的按键在学习/使用时直接消费，防止车机弹出原生浮层
    return (keyCode >= 85 && keyCode <= 90) || keyCode == KeyEvent.KEYCODE_MEDIA_AUDIO_TRACK
      || keyCode == KeyEvent.KEYCODE_MEDIA_EJECT || keyCode >= 131 && keyCode <= 183
      || keyCode >= KeyEvent.KEYCODE_FUNCTION_F1;
  }

  private boolean dispatchTVRemoteEvent(KeyEvent event) {
    String eventType;
    switch (event.getKeyCode()) {
      case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
      case KeyEvent.KEYCODE_BUTTON_START:
        eventType = "playPause";
        break;
      case KeyEvent.KEYCODE_MEDIA_PLAY:
        eventType = "play";
        break;
      case KeyEvent.KEYCODE_MEDIA_PAUSE:
        eventType = "pause";
        break;
      case KeyEvent.KEYCODE_MEDIA_REWIND:
        eventType = "rewind";
        break;
      case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD:
        eventType = "fastForward";
        break;
      case KeyEvent.KEYCODE_MEDIA_STOP:
        eventType = "stop";
        break;
      case KeyEvent.KEYCODE_MEDIA_NEXT:
        eventType = "next";
        break;
      case KeyEvent.KEYCODE_MEDIA_PREVIOUS:
        eventType = "previous";
        break;
      case KeyEvent.KEYCODE_DPAD_DOWN:
      case KeyEvent.KEYCODE_SYSTEM_NAVIGATION_DOWN:
      case KeyEvent.KEYCODE_NUMPAD_2:
        eventType = "down";
        break;
      case KeyEvent.KEYCODE_DPAD_UP:
      case KeyEvent.KEYCODE_SYSTEM_NAVIGATION_UP:
      case KeyEvent.KEYCODE_NUMPAD_8:
        eventType = "up";
        break;
      case KeyEvent.KEYCODE_DPAD_LEFT:
      case KeyEvent.KEYCODE_SYSTEM_NAVIGATION_LEFT:
      case KeyEvent.KEYCODE_NUMPAD_4:
        eventType = "left";
        break;
      case KeyEvent.KEYCODE_DPAD_RIGHT:
      case KeyEvent.KEYCODE_SYSTEM_NAVIGATION_RIGHT:
      case KeyEvent.KEYCODE_NUMPAD_6:
        eventType = "right";
        break;
      case KeyEvent.KEYCODE_DPAD_CENTER:
      case KeyEvent.KEYCODE_ENTER:
      case KeyEvent.KEYCODE_NUMPAD_ENTER:
      case KeyEvent.KEYCODE_BUTTON_A:
      case KeyEvent.KEYCODE_BUTTON_SELECT:
        eventType = "select";
        break;
      case KeyEvent.KEYCODE_MENU:
        eventType = "menu";
        break;
      case KeyEvent.KEYCODE_BACK:
        eventType = "back";
        break;
      default:
        return false;
    }

    if (isMediaRemoteKey(event.getKeyCode()) && event.getAction() == KeyEvent.ACTION_DOWN && event.getRepeatCount() == 0) {
      LanImportServer.addLog("[Native] 媒体键 keyCode=" + event.getKeyCode() + " (" + eventType + ")");
    }

    UtilsEvent.sendTVRemoteEvent(
      eventType,
      event.getAction(),
      event.getRepeatCount(),
      event.getKeyCode()
    );
    return true;
  }

  private boolean isMediaRemoteKey(int keyCode) {
    switch (keyCode) {
      case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
      case KeyEvent.KEYCODE_BUTTON_START:
      case KeyEvent.KEYCODE_MEDIA_PLAY:
      case KeyEvent.KEYCODE_MEDIA_PAUSE:
      case KeyEvent.KEYCODE_MEDIA_REWIND:
      case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD:
      case KeyEvent.KEYCODE_MEDIA_STOP:
      case KeyEvent.KEYCODE_MEDIA_NEXT:
      case KeyEvent.KEYCODE_MEDIA_PREVIOUS:
      case KeyEvent.KEYCODE_HEADSETHOOK:
        return true;
      default:
        return false;
    }
  }

  private boolean isHandledTVRemoteKey(int keyCode) {
    switch (keyCode) {
      case KeyEvent.KEYCODE_DPAD_DOWN:
      case KeyEvent.KEYCODE_SYSTEM_NAVIGATION_DOWN:
      case KeyEvent.KEYCODE_NUMPAD_2:
      case KeyEvent.KEYCODE_DPAD_UP:
      case KeyEvent.KEYCODE_SYSTEM_NAVIGATION_UP:
      case KeyEvent.KEYCODE_NUMPAD_8:
      case KeyEvent.KEYCODE_DPAD_LEFT:
      case KeyEvent.KEYCODE_SYSTEM_NAVIGATION_LEFT:
      case KeyEvent.KEYCODE_NUMPAD_4:
      case KeyEvent.KEYCODE_DPAD_RIGHT:
      case KeyEvent.KEYCODE_SYSTEM_NAVIGATION_RIGHT:
      case KeyEvent.KEYCODE_NUMPAD_6:
      case KeyEvent.KEYCODE_DPAD_CENTER:
      case KeyEvent.KEYCODE_ENTER:
      case KeyEvent.KEYCODE_NUMPAD_ENTER:
      case KeyEvent.KEYCODE_BUTTON_A:
      case KeyEvent.KEYCODE_BUTTON_SELECT:
      case KeyEvent.KEYCODE_MENU:
      case KeyEvent.KEYCODE_BACK:
        return true;
      default:
        return false;
    }
  }

}
