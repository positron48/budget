package tech.positroid.budget;

import android.app.Activity;
import android.content.Intent;
import android.content.MutableContextWrapper;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.*;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialException;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Collections;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final String ORIGIN = "https://budget.positroid.tech";
    private static final String START = ORIGIN + "/__pocket/index.html";
    private WebView web;
    private SessionVault vault;
    private Updates updates;
    private volatile String incoming = "";
    private ValueCallback<Uri[]> picker;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        acceptLink(getIntent());
        vault = new SessionVault(this);
        updates = new Updates(this);
        web = new WebView(this);
        WebSettings settings = web.getSettings();
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setJavaScriptEnabled(true);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        CookieManager.getInstance().setAcceptCookie(false);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return true;
            }

            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                String url = request.getUrl().toString();
                if (url.startsWith(ORIGIN + "/__pocket/") && request.getMethod().equals("GET")) {
                    String name = request.getUrl().getLastPathSegment();
                    if (name != null && name.matches("(index\\.html|app\\.(css|js)|kitten\\.png|[a-zA-Z0-9._-]+\\.woff2)")) {
                        String mime = name.endsWith(".js") ? "application/javascript" :
                                name.endsWith(".css") ? "text/css" : name.endsWith(".woff2") ?
                                "font/woff2" : name.endsWith(".png") ? "image/png" : "text/html";
                        try {
                            return new WebResourceResponse(mime, "UTF-8", getAssets().open(name));
                        } catch (IOException ignored) { }
                    }
                }
                // Only the packaged document may use the native bridge. No remote HTML or scripts.
                if (!request.isForMainFrame() && request.getMethod().equals("POST") &&
                        (url.startsWith(ORIGIN + "/grpc/budget.v1.") ||
                         url.equals(ORIGIN + "/api/telegram/link"))) return null;
                return new WebResourceResponse("text/plain", "UTF-8", 403, "Blocked",
                        Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> result,
                                                       FileChooserParams params) {
                if (picker != null) picker.onReceiveValue(null);
                picker = result;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
                try {
                    startActivityForResult(intent, 1);
                } catch (android.content.ActivityNotFoundException e) {
                    picker = null;
                    result.onReceiveValue(null);
                }
                return true;
            }
        });
        web.addJavascriptInterface(new Bridge(), "Pocket");
        setContentView(web);
        web.loadUrl(START);
    }

    @Override protected void onActivityResult(int requestCode, int resultCode, Intent intent) {
        super.onActivityResult(requestCode, resultCode, intent);
        if (requestCode == 1 && picker != null) {
            Uri uri = resultCode == RESULT_OK && intent != null ? intent.getData() : null;
            picker.onReceiveValue(uri != null && "content".equals(uri.getScheme()) &&
                    !getPackageName().concat(".updates").equals(uri.getAuthority()) ? new Uri[]{uri} : null);
            picker = null;
        }
    }

    // Never navigate the WebView to an incoming URL. UI validates it again before preview.
    private void acceptLink(Intent intent) {
        if (!Intent.ACTION_VIEW.equals(intent.getAction())) return;
        String link = intent.getDataString();
        if (link != null && link.length() < 200 && link.startsWith(ORIGIN + "/oauth/auth")) incoming = link;
        intent.setData(null);
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        acceptLink(intent);
        if (!incoming.isEmpty()) send("linkReceived", "");
    }

    final class Bridge {
        @JavascriptInterface public String readData(String name) { return vault.read("data:" + name); }
        @JavascriptInterface public boolean writeData(String name, String value) {
            return vault.write("data:" + name, value);
        }
        @JavascriptInterface public String takeLink() {
            String link = incoming;
            incoming = "";
            return link;
        }
        @JavascriptInterface public void telegram() {
            runOnUiThread(() -> {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW,
                            Uri.parse("https://t.me/PositroidBudgetBot?start=pocket")));
                } catch (android.content.ActivityNotFoundException ignored) {
                    send("linkReceived", "unavailable");
                }
            });
        }
        @JavascriptInterface public void pasteLink() {
            runOnUiThread(() -> {
                android.content.ClipboardManager clipboard = getSystemService(android.content.ClipboardManager.class);
                android.content.ClipData clip = clipboard.getPrimaryClip();
                CharSequence text = clip == null || clip.getItemCount() == 0 ? null : clip.getItemAt(0).getText();
                String link = text != null && text.length() < 200 ? text.toString().trim() : "";
                send("pasted", link.startsWith(ORIGIN + "/oauth/auth") ? link : "");
            });
        }
        @JavascriptInterface public String read() { return vault.read("session"); }
        @JavascriptInterface public boolean write(String session) { return vault.write("session", session); }
        @JavascriptInterface public String version() { return BuildConfig.VERSION_NAME; }
        @JavascriptInterface public void login() { runOnUiThread(MainActivity.this::login); }
        @JavascriptInterface public void check() { updates.check(); }
        @JavascriptInterface public void install() { runOnUiThread(updates::install); }
    }

    private void login() {
        GetCredentialRequest request = new GetCredentialRequest.Builder()
                .addCredentialOption(new GetSignInWithGoogleOption.Builder(
                        getString(R.string.google_web_client_id)).build()).build();
        CredentialManager.create(this).getCredentialAsync(new MutableContextWrapper(this), request,
                null, getMainExecutor(), new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
            @Override public void onResult(GetCredentialResponse result) {
                try {
                    GoogleIdTokenCredential google = GoogleIdTokenCredential.createFrom(result.getCredential().getData());
                    send("google", google.getIdToken());
                } catch (Exception e) {
                    send("google", "");
                }
            }

            @Override public void onError(GetCredentialException e) {
                send("google", "");
            }
        });
    }

    void send(String event, String value) {
        runOnUiThread(() -> {
            if (web != null && START.equals(web.getUrl())) {
                web.evaluateJavascript("window." + event + "?.(" + JSONObject.quote(value) + ")", null);
            }
        });
    }

    @Override public void onBackPressed() {
        web.evaluateJavascript("window.goBack?.()", handled -> {
            if (!"true".equals(handled)) moveTaskToBack(true);
        });
    }

    @Override protected void onResume() {
        super.onResume();
        if (web != null) send("resumeApp", "");
    }

    @Override protected void onDestroy() {
        if (picker != null) picker.onReceiveValue(null);
        updates.close();
        web.destroy();
        web = null;
        super.onDestroy();
    }
}
