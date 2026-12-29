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
    // 手机纯触屏版：返回键 / 方向键 / 实体键盘 / 媒体键全部交系统与 React Native 默认链路处理
    // （BackHandler、系统输入法、TrackPlayer MediaSession 音乐控制）。
    return super.dispatchKeyEvent(event);
  }
}
