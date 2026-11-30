package app.together.watch;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import java.util.ArrayList;
import java.util.List;

/**
 * TOGETHER: your private room, in an app. Tapping Netflix / Prime Video / Disney+ opens that app
 * and floats a small TOGETHER bubble (call, Pause both, 3-2-1, hearts, messages) on top of it.
 */
public class MainActivity extends Activity {
    static final String SITE = BuildConfig.SITE;
    private static final int REQ_PERMS = 1;
    private static final int REQ_FILE = 2;

    private WebView web;
    private PermissionRequest pendingWebPermission;
    private ValueCallback<Uri[]> fileCallback;
    /** Set while the bubble is showing; the room here is paused so only the bubble is in the call. */
    private boolean handedToBubble = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        web = new WebView(this);
        web.setBackgroundColor(Color.parseColor("#07060D"));
        setContentView(web);
        configure(web, this);

        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri u = req.getUrl();
                if (isOurSite(u.toString())) return false;
                // Anything else (Netflix links, YouTube, etc.) opens in its own app.
                openExternally(u);
                return true;
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                runOnUiThread(() -> {
                    if (!isOurSite(request.getOrigin().toString())) { request.deny(); return; }
                    if (hasCallPermissions()) request.grant(request.getResources());
                    else { pendingWebPermission = request; askCallPermissions(); }
                });
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (fileCallback != null) fileCallback.onReceiveValue(null);
                fileCallback = callback;
                try {
                    startActivityForResult(params.createIntent(), REQ_FILE);
                } catch (ActivityNotFoundException e) {
                    fileCallback = null;
                    return false;
                }
                return true;
            }
        });

        web.addJavascriptInterface(new Bridge(), "TogetherAndroid");

        String start = SITE;
        Uri data = getIntent() != null ? getIntent().getData() : null;
        if (data != null && isOurSite(data.toString())) start = data.toString();
        web.loadUrl(start);

        askCallPermissions();
    }

    /** Shared WebView settings for the app and the bubble. */
    static void configure(WebView w, android.content.Context ctx) {
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(true);
        s.setUserAgentString(s.getUserAgentString() + " TogetherApp/1");
    }

    static boolean isOurSite(String url) {
        return url != null && url.startsWith("https://watchtogether798.github.io/together");
    }

    private void openExternally(Uri u) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, u));
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, "No app can open this link", Toast.LENGTH_SHORT).show();
        }
    }

    /** Called from the website (only our site loads in this WebView). */
    private class Bridge {
        @JavascriptInterface
        public void openService(String name, String url) {
            runOnUiThread(() -> startWatching(name, url));
        }

        @JavascriptInterface
        public void closeBubble() {
            runOnUiThread(() -> stopService(new Intent(MainActivity.this, BubbleService.class)));
        }
    }

    private void startWatching(String name, String url) {
        if (!Settings.canDrawOverlays(this)) {
            Toast.makeText(this, "Turn on \"Allow display over other apps\" for TOGETHER, then come back and tap " + name + " again.", Toast.LENGTH_LONG).show();
            startActivity(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + getPackageName())));
            return;
        }
        if (!hasCallPermissions()) {
            askCallPermissions();
            Toast.makeText(this, "Allow camera and microphone so you can see each other, then tap " + name + " again.", Toast.LENGTH_LONG).show();
            return;
        }

        // Only one place should be in the call: pause the room here while the bubble is open.
        handedToBubble = true;
        web.loadUrl("about:blank");

        Intent bubble = new Intent(this, BubbleService.class);
        if (Build.VERSION.SDK_INT >= 26) startForegroundService(bubble); else startService(bubble);

        String pkg = packageFor(name);
        Intent launch = pkg != null ? getPackageManager().getLaunchIntentForPackage(pkg) : null;
        if (launch != null) {
            launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(launch);
        } else if (pkg != null) {
            Toast.makeText(this, name + " isn't installed. Opening the Play Store.", Toast.LENGTH_LONG).show();
            openExternally(Uri.parse("market://details?id=" + pkg));
        } else {
            openExternally(Uri.parse(url));
        }
    }

    private static String packageFor(String name) {
        if (name == null) return null;
        switch (name) {
            case "Netflix": return "com.netflix.mediaclient";
            case "Prime Video": return "com.amazon.avod.thirdpartyclient";
            case "Disney+": return "com.disney.disneyplus";
            default: return null;
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        // Back from the movie with the bubble closed: bring the room back.
        if (handedToBubble && !BubbleService.running) {
            handedToBubble = false;
            web.loadUrl(SITE + "room/");
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        Uri data = intent.getData();
        if (data != null && isOurSite(data.toString())) {
            handedToBubble = false;
            web.loadUrl(data.toString());
        } else if (handedToBubble && !BubbleService.running) {
            handedToBubble = false;
            web.loadUrl(SITE + "room/");
        }
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    // ---------- permissions ----------
    private boolean hasCallPermissions() {
        return checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
                && checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED;
    }

    private void askCallPermissions() {
        List<String> want = new ArrayList<>();
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) want.add(Manifest.permission.CAMERA);
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) want.add(Manifest.permission.RECORD_AUDIO);
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            want.add(Manifest.permission.POST_NOTIFICATIONS);
        }
        if (!want.isEmpty()) requestPermissions(want.toArray(new String[0]), REQ_PERMS);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode == REQ_PERMS && pendingWebPermission != null) {
            if (hasCallPermissions()) pendingWebPermission.grant(pendingWebPermission.getResources());
            else pendingWebPermission.deny();
            pendingWebPermission = null;
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_FILE && fileCallback != null) {
            fileCallback.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data));
            fileCallback = null;
        }
    }

    @Override
    protected void onDestroy() {
        web.destroy();
        super.onDestroy();
    }
}
