package app.geosyync.preview;

import android.app.Activity;
import android.graphics.Insets;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowInsets;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.Collections;

public final class PreviewActivity extends Activity {
    private static final String APP_HOST = "appassets.androidplatform.net";

    @Override
    public void onCreate(Bundle saved_state) {
        super.onCreate(saved_state);
        WebView web_view = new WebView(this);
        FrameLayout viewport = new FrameLayout(this);
        viewport.addView(web_view, new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            getWindow().setDecorFitsSystemWindows(false);
            viewport.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets safe_area = insets.getInsets(WindowInsets.Type.systemBars()
                    | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(safe_area.left, safe_area.top, safe_area.right, safe_area.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        web_view.getSettings().setJavaScriptEnabled(true);
        web_view.getSettings().setDomStorageEnabled(true);
        web_view.getSettings().setAllowFileAccess(false);
        web_view.getSettings().setAllowContentAccess(false);
        web_view.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !APP_HOST.equals(request.getUrl().getHost());
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                String asset_path = request.getUrl().getPath();
                if (APP_HOST.equals(request.getUrl().getHost())
                        && asset_path != null && !asset_path.contains("..")
                        && (asset_path.equals("/index.html") || asset_path.startsWith("/assets/"))) {
                    String mime_type = "application/octet-stream";
                    if (asset_path.endsWith(".html")) mime_type = "text/html";
                    if (asset_path.endsWith(".js")) mime_type = "text/javascript";
                    if (asset_path.endsWith(".css")) mime_type = "text/css";
                    if (asset_path.endsWith(".png")) mime_type = "image/png";
                    try {
                        return new WebResourceResponse(mime_type, null,
                            getAssets().open(asset_path.substring(1)));
                    } catch (IOException ignored) {
                        // Return the same 404 response as for an unknown route.
                    }
                }
                return new WebResourceResponse("text/plain", "UTF-8", 404,
                    "Not Found", Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
            }
        });
        setContentView(viewport);
        viewport.requestApplyInsets();
        web_view.loadUrl("https://" + APP_HOST + "/index.html");
    }
}
