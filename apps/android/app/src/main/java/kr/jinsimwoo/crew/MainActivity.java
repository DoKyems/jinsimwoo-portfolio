package kr.jinsimwoo.crew;

import android.app.Activity;
import android.annotation.SuppressLint;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.database.Cursor;
import android.provider.ContactsContract;
import android.graphics.Color;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.CookieManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import androidx.webkit.WebSettingsCompat;
import androidx.webkit.JavaScriptReplyProxy;
import java.util.ArrayList;
import java.util.Collections;
import org.json.JSONObject;

public class MainActivity extends Activity {
    private static final int FILE_REQUEST = 200;
    private static final int CONTACT_REQUEST = 201;
    private DocumentFiles documentFiles;
    private JavaScriptReplyProxy contactReply;
    private String contactRequestId;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private FrameLayout root;
    private LinearLayout overlay;
    private WebView web;
    private ValueCallback<Uri[]> fileCallback;
    private boolean navigationFailed;
    private final Runnable timeout = () -> showError("연결이 지연되고 있습니다", "인터넷 연결을 확인하고 다시 시도해 주세요.");

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.WHITE);
        setContentView(root);
        if (Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                android.graphics.Insets system = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(system.left, system.top, system.right, system.bottom);
            } else {
                view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(), insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            }
            return insets;
        });
        if (Build.VERSION.SDK_INT >= 33)
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(0, this::goBack);
        createWebView();
        loadApp();
    }

    private int dp(int value) { return Math.round(value * getResources().getDisplayMetrics().density); }

    private void createWebView() {
        try {
            web = new WebView(this);
            root.addView(web, 0, new FrameLayout.LayoutParams(-1, -1));
            web.setBackgroundColor(Color.WHITE);
            WebSettings settings = web.getSettings();
            settings.setJavaScriptEnabled(true);
            settings.setDomStorageEnabled(true);
            settings.setAllowFileAccess(false);
            settings.setAllowContentAccess(true); // User-selected photos only; no broad storage permission.
            settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
            settings.setMediaPlaybackRequiresUserGesture(true);
            settings.setBuiltInZoomControls(false);
            settings.setSupportMultipleWindows(true);
            settings.setJavaScriptCanOpenWindowsAutomatically(false);
            settings.setUserAgentString(settings.getUserAgentString() + " JinsimwooAndroid/1.3.0 JinsimwooContacts/1");
            CookieManager.getInstance().setAcceptCookie(true);
            CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
            web.setDownloadListener((url, agent, disposition, mime, length) -> openExternal(url));
            if (WebViewFeature.isFeatureSupported(WebViewFeature.ALGORITHMIC_DARKENING))
                WebSettingsCompat.setAlgorithmicDarkeningAllowed(settings, false);
            if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
                documentFiles = new DocumentFiles(this, web);
                WebViewCompat.addWebMessageListener(web, "JinsimwooDocuments", Collections.singleton(AppLinks.ORIGIN),
                    (view, message, origin, mainFrame, reply) -> {
                        if (mainFrame && AppLinks.isApp(origin.toString()) && AppLinks.isApp(view.getUrl()) && documentFiles != null)
                            documentFiles.receive(message.getData(), reply);
                    });
                WebViewCompat.addWebMessageListener(web, "JinsimwooNative", Collections.singleton(AppLinks.ORIGIN),
                    (view, message, origin, mainFrame, reply) -> {
                        if (!mainFrame || !AppLinks.isApp(origin.toString()) || !AppLinks.isApp(view.getUrl())) return;
                        try {
                            String raw = message.getData();
                            if (raw == null || raw.length() > 8192) return;
                            JSONObject data = new JSONObject(raw);
                            String action = data.optString("action");
                            if (action.equals("theme")) {
                                String color = data.optString("color");
                                if (color.matches("#[0-9a-fA-F]{6}")) applyTheme(Color.parseColor(color), data.optBoolean("dark"));
                            } else if (action.equals("pick-contact")) {
                                pickContact(data.optString("id"), reply);
                            } else if (action.equals("copy")) {
                                String text = data.optString("text");
                                if (text.length() > 4096) return;
                                ((ClipboardManager) getSystemService(CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("진심우", text));
                                reply.postMessage(new JSONObject().put("id", data.optString("id")).put("ok", true).toString());
                            }
                        } catch (Exception ignored) { }
                    });
            }
            web.setWebViewClient(new WebViewClient() {
                @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                    if (!request.isForMainFrame()) return false;
                    String url = request.getUrl().toString();
                    if (AppLinks.isApp(url) && !request.getUrl().getPath().endsWith(".apk")) return false;
                    if (request.hasGesture()) openExternal(url);
                    return true;
                }
                @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                    if (documentFiles != null) documentFiles.reset();
                    contactReply = null; contactRequestId = null;
                    navigationFailed = false;
                    handler.removeCallbacks(timeout);
                    handler.postDelayed(timeout, 20000);
                }
                @Override public void onPageCommitVisible(WebView view, String url) {
                    if (!navigationFailed && AppLinks.isApp(url)) hideOverlay();
                }
                @Override public void onPageFinished(WebView view, String url) {
                    handler.removeCallbacks(timeout);
                    CookieManager.getInstance().flush();
                    if (!navigationFailed && AppLinks.isApp(url)) {
                        hideOverlay();
                        view.evaluateJavascript("(()=>{if(!window.JinsimwooNative||window.__jwTheme)return;window.__jwTheme=true;const update=()=>{const d=document.documentElement.classList.contains('dark');JinsimwooNative.postMessage(JSON.stringify({action:'theme',dark:d,color:d?'#000000':'#ffffff'}));};update();new MutationObserver(update).observe(document.documentElement,{attributes:true,attributeFilter:['class']});})()", null);
                    }
                }
                @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                    if (request.isForMainFrame()) { navigationFailed = true; showError("연결할 수 없습니다", "인터넷 연결을 확인하고 다시 시도해 주세요."); }
                }
                @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
                    if (request.isForMainFrame() && response.getStatusCode() >= 400) { navigationFailed = true; showError("화면을 불러오지 못했습니다", "잠시 후 다시 시도해 주세요. 저장된 기록은 유지됩니다."); }
                }
                @Override public void onReceivedSslError(WebView view, SslErrorHandler ssl, SslError error) {
                    ssl.cancel(); navigationFailed = true;
                    showError("보안 연결을 확인해 주세요", "휴대폰 날짜·시간과 인터넷 연결을 확인해 주세요.");
                }
                @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                    handler.removeCallbacks(timeout);
                    if (documentFiles != null) { documentFiles.close(); documentFiles = null; }
                    root.removeView(view); view.destroy(); web = null;
                    showError("앱을 다시 열어 주세요", "화면이 종료되었습니다. 저장된 기록은 유지됩니다.");
                    return true;
                }
            });
            web.setWebChromeClient(new WebChromeClient() {
                @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                    if (!AppLinks.isApp(view.getUrl())) return false;
                    if (fileCallback != null) fileCallback.onReceiveValue(null);
                    fileCallback = callback;
                    try { startActivityForResult(params.createIntent(), FILE_REQUEST); }
                    catch (Exception ex) { fileCallback.onReceiveValue(null); fileCallback = null; Toast.makeText(MainActivity.this, "사진·파일 선택 앱을 사용할 수 없습니다.", Toast.LENGTH_LONG).show(); }
                    return true;
                }
                @Override public boolean onCreateWindow(WebView view, boolean dialog, boolean userGesture, android.os.Message result) {
                    if (!userGesture) return false;
                    WebView popup = new WebView(MainActivity.this);
                    popup.setWebViewClient(new WebViewClient() {
                        @Override public boolean shouldOverrideUrlLoading(WebView child, WebResourceRequest request) {
                            String url = request.getUrl().toString();
                            if (AppLinks.isApp(url)) web.loadUrl(url); else openExternal(url);
                            child.destroy(); return true;
                        }
                    });
                    ((WebView.WebViewTransport) result.obj).setWebView(popup); result.sendToTarget();
                    handler.postDelayed(() -> { try { popup.destroy(); } catch (Exception ignored) {} }, 15000);
                    return true;
                }
            });
        } catch (RuntimeException error) {
            web = null;
            showError("Android System WebView 업데이트 필요", "Play 스토어에서 Android System WebView를 업데이트한 뒤 다시 실행해 주세요.");
        }
    }

    private void applyTheme(int color, boolean dark) {
        root.setBackgroundColor(color);
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController control = getWindow().getInsetsController();
            if (control != null) {
                int mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
                control.setSystemBarsAppearance(dark ? 0 : mask, mask);
            }
        } else {
            getWindow().setStatusBarColor(color); getWindow().setNavigationBarColor(color);
            getWindow().getDecorView().setSystemUiVisibility(dark ? 0 : View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        }
    }

    private void pickContact(String id, JavaScriptReplyProxy reply) {
        if (!id.matches("[a-zA-Z0-9-]{16,80}")) return;
        if (contactReply != null) {
            try { reply.postMessage(new JSONObject().put("id", id).put("ok", false).put("error", "연락처 선택 화면이 이미 열려 있습니다.").toString()); }
            catch (Exception ignored) { }
            return;
        }
        contactReply = reply; contactRequestId = id;
        try {
            // System picker grants access only to the selected phone row.
            // Do not request broad READ_CONTACTS permission.
            Intent pick = new Intent(Intent.ACTION_PICK);
            pick.setType(ContactsContract.CommonDataKinds.Phone.CONTENT_TYPE);
            startActivityForResult(pick, CONTACT_REQUEST);
        } catch (Exception error) {
            finishContact(null, false, "연락처 선택 앱을 사용할 수 없습니다. 연락처 파일로 가져와 주세요.");
        }
    }

    private void finishContact(JSONObject contact, boolean cancelled, String error) {
        JavaScriptReplyProxy reply = contactReply;
        String id = contactRequestId;
        contactReply = null; contactRequestId = null;
        if (reply == null || web == null || !AppLinks.isApp(web.getUrl())) return;
        try {
            JSONObject result = new JSONObject().put("id", id).put("ok", error == null).put("cancelled", cancelled);
            if (contact != null) result.put("contact", contact);
            if (error != null) result.put("error", error);
            reply.postMessage(result.toString());
        } catch (Exception ignored) { }
    }

    private void loadApp() {
        if (web == null) createWebView();
        if (web == null) return;
        showLoading(); navigationFailed = false;
        web.loadUrl(AppLinks.ORIGIN + "/");
    }
    private void openExternal(String url) {
        try {
            Uri uri = Uri.parse(url); String scheme = uri.getScheme();
            if ("tel".equals(scheme)) startActivity(new Intent(Intent.ACTION_DIAL, uri));
            else if ("https".equals(scheme) || "http".equals(scheme) || "kakaomap".equals(scheme) || "nmap".equals(scheme))
                startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (Exception ex) { Toast.makeText(this, "연결할 앱을 찾을 수 없습니다.", Toast.LENGTH_SHORT).show(); }
    }
    private void createOverlay(boolean loading) {
        if (overlay != null) root.removeView(overlay);
        overlay = new LinearLayout(this); overlay.setOrientation(LinearLayout.VERTICAL);
        overlay.setGravity(Gravity.CENTER); overlay.setPadding(dp(28), dp(24), dp(28), dp(24));
        overlay.setBackgroundColor(Color.WHITE);
        root.addView(overlay, new FrameLayout.LayoutParams(-1, -1));
        if (loading) {
            int width = Math.round(Math.min(getResources().getDisplayMetrics().widthPixels * 0.46f, dp(192)) * 0.88f);
            overlay.addView(new LoadingLogo(this), new LinearLayout.LayoutParams(width, width * 2 / 3));
            return;
        }
        ImageView logo = new ImageView(this); logo.setImageResource(R.drawable.app_logo);
        logo.setContentDescription("진심우"); logo.setScaleType(ImageView.ScaleType.FIT_CENTER);
        overlay.addView(logo, new LinearLayout.LayoutParams(dp(180), dp(100)));
    }
    private void showLoading() {
        createOverlay(true);
    }
    private void showError(String title, String detail) {
        if (isFinishing() || root == null) return;
        handler.removeCallbacks(timeout); createOverlay(false);
        TextView heading = new TextView(this); heading.setText(title); heading.setTextSize(20); heading.setTextColor(Color.BLACK);
        heading.setGravity(Gravity.CENTER); heading.setPadding(0, dp(22), 0, dp(12)); overlay.addView(heading);
        TextView body = new TextView(this); body.setText(detail); body.setTextSize(15); body.setTextColor(Color.DKGRAY); body.setGravity(Gravity.CENTER); overlay.addView(body);
        Button retry = new Button(this); retry.setText("다시 열기"); retry.setOnClickListener(v -> loadApp());
        LinearLayout.LayoutParams size = new LinearLayout.LayoutParams(-1, dp(52)); size.topMargin = dp(24); overlay.addView(retry, size);
    }
    private void hideOverlay() { handler.removeCallbacks(timeout); if (overlay != null) { root.removeView(overlay); overlay = null; } }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == DocumentFiles.REQUEST && documentFiles != null) {
            documentFiles.selected(resultCode, data); return;
        }
        if (requestCode == CONTACT_REQUEST && contactReply != null) {
            if (resultCode != RESULT_OK || data == null || data.getData() == null) {
                finishContact(null, true, null); return;
            }
            Uri selected = data.getData();
            if (!"content".equals(selected.getScheme())) {
                finishContact(null, false, "연락처를 읽을 수 없습니다."); return;
            }
            String[] projection = {ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME, ContactsContract.CommonDataKinds.Phone.NUMBER};
            try (Cursor cursor = getContentResolver().query(selected, projection, null, null, null)) {
                if (cursor == null || !cursor.moveToFirst()) {
                    finishContact(null, false, "선택한 연락처에 전화번호가 없습니다."); return;
                }
                String name = cursor.getString(cursor.getColumnIndexOrThrow(projection[0]));
                String phone = cursor.getString(cursor.getColumnIndexOrThrow(projection[1]));
                JSONObject contact = new JSONObject().put("name", name == null ? "" : name).put("tel", phone == null ? "" : phone);
                finishContact(contact, false, null);
            } catch (Exception error) {
                finishContact(null, false, "선택한 연락처를 읽지 못했습니다. 연락처 파일로 가져와 주세요.");
            }
            return;
        }
        if (requestCode == FILE_REQUEST && fileCallback != null) {
            Uri[] parsed = WebChromeClient.FileChooserParams.parseResult(resultCode, data);
            ArrayList<Uri> safe = new ArrayList<>();
            if (parsed != null) for (Uri uri : parsed) if ("content".equals(uri.getScheme())) safe.add(uri);
            fileCallback.onReceiveValue(safe.isEmpty() ? null : safe.toArray(new Uri[0])); fileCallback = null;
        }
    }
    private void goBack() {
        if (web == null || overlay != null) { moveTaskToBack(true); return; }
        web.evaluateJavascript("(()=>{if(document.querySelector('[role=dialog]')){document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));return true;}return false;})()", result -> {
            if (!"true".equals(result)) { if (web != null && web.canGoBack()) web.goBack(); else moveTaskToBack(true); }
        });
    }
    // API 33+ uses OnBackInvokedDispatcher registered in onCreate; this is the API 26–32 fallback.
    @SuppressLint("GestureBackNavigation")
    @Override public void onBackPressed() { goBack(); }
    @Override protected void onPause() { if (web != null) { CookieManager.getInstance().flush(); web.onPause(); } super.onPause(); }
    @Override protected void onResume() {
        super.onResume();
        if (web != null) {
            web.onResume();
            if (AppLinks.isApp(web.getUrl())) web.evaluateJavascript("document.dispatchEvent(new Event('visibilitychange'));", null);
        }
    }
    @Override protected void onDestroy() {
        contactReply = null; contactRequestId = null;
        if (documentFiles != null) documentFiles.close();
        handler.removeCallbacksAndMessages(null);
        if (fileCallback != null) { fileCallback.onReceiveValue(null); fileCallback = null; }
        if (web != null) { root.removeView(web); web.destroy(); web = null; }
        super.onDestroy();
    }
}
