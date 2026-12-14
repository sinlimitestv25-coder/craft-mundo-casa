package app.craftmundocasa;

import android.app.Activity;
import android.app.UiModeManager;
import android.content.res.Configuration;
import android.graphics.Color;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.InputDevice;
import android.view.KeyEvent;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.Manifest;
import android.content.pm.PackageManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

public class MainActivity extends Activity {
    private static final String BASE = "https://craft-mundo-casa.vercel.app/";
    private WebView web;
    private String url;
    private long lastBack = 0;
    private final Handler h = new Handler(Looper.getMainLooper());
    private PermissionRequest pendingReq = null;

    @Override
    public void onRequestPermissionsResult(int code, String[] perms, int[] res) {
        super.onRequestPermissionsResult(code, perms, res);
        if (pendingReq != null) {
            if (res.length > 0 && res[0] == PackageManager.PERMISSION_GRANTED) pendingReq.grant(pendingReq.getResources()); else pendingReq.deny();
            pendingReq = null;
        }
    }

    // Estado del control, en el orden "standard" del navegador (0=X/cruz, 1=O, 2=cuadrado, 3=triangulo, 4=L1, 5=R1, 6=L2, 7=R2, 8=Share, 9=Options, 10=L3, 11=R3, 12-15=cruceta, 16=PS)
    private final boolean[] btn = new boolean[18];
    private final float[] ax = new float[4];
    private volatile boolean seen = false;
    private volatile boolean trigL = false, trigR = false, keyL2 = false, keyR2 = false;
    private volatile int lastKey = 0;
    private volatile String dev = "";

    public class PadBridge {
        @JavascriptInterface
        public String state() {
            StringBuilder sb = new StringBuilder("{\"seen\":").append(seen).append(",\"k\":").append(lastKey)
                .append(",\"dev\":\"").append(dev.replace("\"", "")).append("\",\"b\":[");
            for (int i = 0; i < btn.length; i++) sb.append(i > 0 ? "," : "").append(btn[i] ? 1 : 0);
            sb.append("],\"a\":[");
            for (int i = 0; i < ax.length; i++) sb.append(i > 0 ? "," : "").append(ax[i]);
            return sb.append("]}").toString();
        }
    }

    private static int padIndex(int code) {
        switch (code) {
            case KeyEvent.KEYCODE_BUTTON_A: return 0;
            case KeyEvent.KEYCODE_BUTTON_B: return 1;
            case KeyEvent.KEYCODE_BUTTON_X: return 2;
            case KeyEvent.KEYCODE_BUTTON_Y: return 3;
            case KeyEvent.KEYCODE_BUTTON_L1: return 4;
            case KeyEvent.KEYCODE_BUTTON_R1: return 5;
            case KeyEvent.KEYCODE_BUTTON_L2: return 6;
            case KeyEvent.KEYCODE_BUTTON_R2: return 7;
            case KeyEvent.KEYCODE_BUTTON_SELECT: return 8;
            case KeyEvent.KEYCODE_BUTTON_START: return 9;
            case KeyEvent.KEYCODE_BUTTON_THUMBL: return 10;
            case KeyEvent.KEYCODE_BUTTON_THUMBR: return 11;
            case KeyEvent.KEYCODE_DPAD_UP: return 12;
            case KeyEvent.KEYCODE_DPAD_DOWN: return 13;
            case KeyEvent.KEYCODE_DPAD_LEFT: return 14;
            case KeyEvent.KEYCODE_DPAD_RIGHT: return 15;
            case KeyEvent.KEYCODE_BUTTON_MODE: return 16;
            case KeyEvent.KEYCODE_DPAD_CENTER: case KeyEvent.KEYCODE_ENTER: return 0;
            default: return -1;
        }
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent e) {
        int src = e.getSource();
        boolean fromPad = (src & InputDevice.SOURCE_GAMEPAD) == InputDevice.SOURCE_GAMEPAD
                || (src & InputDevice.SOURCE_JOYSTICK) == InputDevice.SOURCE_JOYSTICK
                || (src & InputDevice.SOURCE_DPAD) == InputDevice.SOURCE_DPAD;
        int code = e.getKeyCode();
        if (code == KeyEvent.KEYCODE_BACK || code == KeyEvent.KEYCODE_HOME) return super.dispatchKeyEvent(e);
        int i = padIndex(code);
        boolean isBtnCode = code >= KeyEvent.KEYCODE_BUTTON_A && code <= KeyEvent.KEYCODE_BUTTON_MODE;
        if (fromPad && (i >= 0 || isBtnCode)) {
            seen = true; lastKey = code;
            if (e.getDevice() != null) dev = e.getDevice().getName();
            if (i < 0) { i = 17; }   // boton sin asignar (p. ej. el panel tactil del control): se usa para hablar
            if (i >= 0 && e.getAction() != KeyEvent.ACTION_MULTIPLE) {
                boolean down = e.getAction() == KeyEvent.ACTION_DOWN;
                if (i == 6) { keyL2 = down; down = down || trigL; }
                if (i == 7) { keyR2 = down; down = down || trigR; }
                btn[i] = down;
            }
            return true;
        }
        return super.dispatchKeyEvent(e);
    }

    @Override
    public boolean dispatchGenericMotionEvent(MotionEvent m) {
        if ((m.getSource() & InputDevice.SOURCE_JOYSTICK) == InputDevice.SOURCE_JOYSTICK && m.getAction() == MotionEvent.ACTION_MOVE) {
            seen = true;
            if (m.getDevice() != null) dev = m.getDevice().getName();
            ax[0] = m.getAxisValue(MotionEvent.AXIS_X);
            ax[1] = m.getAxisValue(MotionEvent.AXIS_Y);
            boolean zr = m.getDevice() != null && m.getDevice().getMotionRange(MotionEvent.AXIS_Z) != null;
            ax[2] = m.getAxisValue(zr ? MotionEvent.AXIS_Z : MotionEvent.AXIS_RX);
            ax[3] = m.getAxisValue(zr ? MotionEvent.AXIS_RZ : MotionEvent.AXIS_RY);
            float hx = m.getAxisValue(MotionEvent.AXIS_HAT_X), hy = m.getAxisValue(MotionEvent.AXIS_HAT_Y);
            if (hx != 0 || hy != 0 || btn[12] || btn[13] || btn[14] || btn[15]) {
                btn[12] = hy < -0.5; btn[13] = hy > 0.5; btn[14] = hx < -0.5; btn[15] = hx > 0.5;
            }
            float lt = Math.max(m.getAxisValue(MotionEvent.AXIS_LTRIGGER), m.getAxisValue(MotionEvent.AXIS_BRAKE));
            float rt = Math.max(m.getAxisValue(MotionEvent.AXIS_RTRIGGER), m.getAxisValue(MotionEvent.AXIS_GAS));
            trigL = lt > 0.5; trigR = rt > 0.5;
            btn[6] = trigL || keyL2; btn[7] = trigR || keyR2;
            return true;
        }
        return super.dispatchGenericMotionEvent(m);
    }

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        UiModeManager um = (UiModeManager) getSystemService(UI_MODE_SERVICE);
        boolean tv = um != null && um.getCurrentModeType() == Configuration.UI_MODE_TYPE_TELEVISION;
        url = tv ? BASE + "#tv" : BASE;

        web = new WebView(this);
        web.setBackgroundColor(Color.BLACK);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest req) {
                runOnUiThread(() -> {
                    if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                        req.grant(req.getResources());
                    } else {
                        pendingReq = req;
                        requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, 7);
                    }
                });
            }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) {
                    v.loadData("<html><body style='background:#111;color:#fff;font-family:sans-serif;text-align:center;padding-top:20vh;font-size:28px'>Sin conexi&oacute;n. Reintentando&hellip;</body></html>", "text/html", "utf-8");
                    h.postDelayed(() -> web.loadUrl(url), 5000);
                }
            }
            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return !r.getUrl().getHost().endsWith("vercel.app");
            }
        });
        web.addJavascriptInterface(new PadBridge(), "AndroidPad");
        setContentView(web);
        web.loadUrl(url);
        immersive();
    }

    private void immersive() {
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_FULLSCREEN
                | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
    }

    @Override
    public void onWindowFocusChanged(boolean f) {
        super.onWindowFocusChanged(f);
        if (f) immersive();
    }

    @Override
    protected void onResume() { super.onResume(); web.onResume(); }

    @Override
    protected void onPause() { web.onPause(); super.onPause(); }

    @Override
    public void onBackPressed() {
        long now = System.currentTimeMillis();
        if (now - lastBack < 2000) { finish(); return; }
        lastBack = now;
        Toast.makeText(this, "Pulsa Atrás otra vez para salir", Toast.LENGTH_SHORT).show();
    }

    @Override
    protected void onDestroy() { h.removeCallbacksAndMessages(null); web.destroy(); super.onDestroy(); }
}
