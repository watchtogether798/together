package app.together.watch;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.IBinder;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.webkit.PermissionRequest;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * The floating TOGETHER bubble that stays on top of Netflix / Prime Video / Disney+.
 * It shows the compact room (your partner's call, Pause both, 3-2-1, hearts and messages).
 * Drag it by its top bar, shrink it to a heart, or close it.
 */
public class BubbleService extends Service {
    static volatile boolean running = false;
    private static final String CHANNEL = "bubble";
    private static final String ACTION_STOP = "app.together.watch.STOP_BUBBLE";

    private WindowManager wm;
    private LinearLayout root;
    private WebView web;
    private TextView minimize;
    private WindowManager.LayoutParams params;
    private boolean small = false;

    @Override
    public IBinder onBind(Intent intent) { return null; }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            stopSelf();
            return START_NOT_STICKY;
        }
        startInForeground();
        if (root == null) showBubble();
        return START_NOT_STICKY;
    }

    private void startInForeground() {
        NotificationManager nm = getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel(CHANNEL, "Floating TOGETHER", NotificationManager.IMPORTANCE_LOW));

        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        PendingIntent stop = PendingIntent.getService(this, 1, new Intent(this, BubbleService.class).setAction(ACTION_STOP), PendingIntent.FLAG_IMMUTABLE);

        Notification n = new Notification.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.ic_heart)
                .setContentTitle("TOGETHER is floating over your movie")
                .setContentText("Tap to open your room")
                .setContentIntent(open)
                .addAction(new Notification.Action.Builder(null, "Close bubble", stop).build())
                .setOngoing(true)
                .build();

        if (Build.VERSION.SDK_INT >= 29) {
            startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_CAMERA | ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
        } else {
            startForeground(1, n);
        }
    }

    private int dp(float v) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()));
    }

    private void showBubble() {
        running = true;
        wm = getSystemService(WindowManager.class);

        root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.parseColor("#F007060D"));
        bg.setCornerRadius(dp(18));
        bg.setStroke(dp(1), Color.parseColor("#55FF7EB6"));
        root.setBackground(bg);
        root.setClipToOutline(true);
        root.setElevation(dp(12));

        // Top bar: drag handle, shrink, close
        LinearLayout bar = new LinearLayout(this);
        bar.setOrientation(LinearLayout.HORIZONTAL);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.setPadding(dp(12), dp(6), dp(6), dp(6));

        TextView title = new TextView(this);
        title.setText("❤  TOGETHER");
        title.setTextColor(Color.WHITE);
        title.setTextSize(13);
        bar.addView(title, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f));

        minimize = button("—");
        minimize.setOnClickListener(v -> toggleSmall());
        bar.addView(minimize);

        TextView close = button("✕");
        close.setOnClickListener(v -> stopSelf());
        bar.addView(close);
        root.addView(bar);

        web = new WebView(this);
        MainActivity.configure(web, this);
        web.setBackgroundColor(Color.parseColor("#07060D"));
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                return !MainActivity.isOurSite(req.getUrl().toString());
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                // Camera and mic were already allowed in the app before the bubble opened.
                if (MainActivity.isOurSite(request.getOrigin().toString())) request.grant(request.getResources());
                else request.deny();
            }
        });
        web.addJavascriptInterface(new Object() {
            @android.webkit.JavascriptInterface
            public void closeBubble() { root.post(BubbleService.this::stopSelf); }

            @android.webkit.JavascriptInterface
            public void openService(String name, String url) { /* already watching */ }
        }, "TogetherAndroid");
        web.loadUrl(MainActivity.SITE + "bubble/");
        root.addView(web, new LinearLayout.LayoutParams(dp(300), dp(400)));

        params = new WindowManager.LayoutParams(
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.WRAP_CONTENT,
                WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                // Touches outside the bubble go to the movie; the bubble can still take typing.
                WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
                PixelFormat.TRANSLUCENT);
        params.gravity = Gravity.TOP | Gravity.START;
        params.x = dp(12);
        params.y = dp(80);

        bar.setOnTouchListener(new View.OnTouchListener() {
            private int startX, startY;
            private float touchX, touchY;

            @Override
            public boolean onTouch(View v, MotionEvent e) {
                switch (e.getAction()) {
                    case MotionEvent.ACTION_DOWN:
                        startX = params.x; startY = params.y;
                        touchX = e.getRawX(); touchY = e.getRawY();
                        return true;
                    case MotionEvent.ACTION_MOVE:
                        params.x = startX + Math.round(e.getRawX() - touchX);
                        params.y = startY + Math.round(e.getRawY() - touchY);
                        wm.updateViewLayout(root, params);
                        return true;
                    default:
                        return false;
                }
            }
        });

        wm.addView(root, params);
    }

    private TextView button(String label) {
        TextView b = new TextView(this);
        b.setText(label);
        b.setTextColor(Color.WHITE);
        b.setTextSize(16);
        b.setGravity(Gravity.CENTER);
        b.setPadding(dp(10), dp(4), dp(10), dp(4));
        return b;
    }

    /** Shrink to just the top bar (the call keeps going), or grow back. */
    private void toggleSmall() {
        small = !small;
        web.setVisibility(small ? View.GONE : View.VISIBLE);
        minimize.setText(small ? "▢" : "—");
        wm.updateViewLayout(root, params);
    }

    @Override
    public void onDestroy() {
        running = false;
        if (web != null) {
            web.loadUrl("about:blank");
            web.destroy();
        }
        if (root != null && wm != null) wm.removeView(root);
        root = null;
        super.onDestroy();
    }
}
