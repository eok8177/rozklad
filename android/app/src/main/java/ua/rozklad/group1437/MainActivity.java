package ua.rozklad.group1437;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Insets;
import android.graphics.Typeface;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private static final String SITE_URL = "https://rozklad-143-7.eok8177.chatgpt.site/";
    private static final String SITE_HOST = "rozklad-143-7.eok8177.chatgpt.site";
    private static final int BRAND = Color.rgb(27, 68, 53);
    private static final int SURFACE = Color.rgb(245, 245, 240);
    private WebView webView;
    private ProgressBar progress;
    private LinearLayout errorPanel;
    private boolean mainLoadFailed;
    private boolean pageReady;
    private String widgetSection = "";
    private String widgetDate = "";

    @Override
    @SuppressLint("SetJavaScriptEnabled")
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        readWidgetIntent(getIntent());
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(BRAND);
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
        } else {
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        }
        getWindow().setStatusBarColor(BRAND);
        getWindow().setNavigationBarColor(BRAND);
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return WindowInsets.CONSUMED;
            }
            view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(),
                insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets.consumeSystemWindowInsets();
        });

        webView = new WebView(this);
        webView.setBackgroundColor(SURFACE);
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setGeolocationEnabled(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setBuiltInZoomControls(true);
        settings.setDisplayZoomControls(false);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setTextZoom(100);
        root.addView(webView, new FrameLayout.LayoutParams(-1, -1));

        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progress.setMax(100);
        progress.setProgressTintList(ColorStateList.valueOf(Color.rgb(195, 223, 128)));
        root.addView(progress, new FrameLayout.LayoutParams(-1, dp(3), Gravity.TOP));
        errorPanel = makeErrorPanel();
        root.addView(errorPanel, new FrameLayout.LayoutParams(-1, -1));
        setContentView(root);

        webView.setWebChromeClient(new WebChromeClient() {
            @Override public void onProgressChanged(WebView view, int newProgress) {
                progress.setProgress(newProgress);
                progress.setVisibility(newProgress == 100 || mainLoadFailed ? View.GONE : View.VISIBLE);
            }
        });
        webView.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (!request.isForMainFrame()) return false;
                Uri uri = request.getUrl();
                if (isInternal(uri)) return false;
                if (request.hasGesture()) openExternal(uri);
                return true;
            }
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
                if (isInternal(Uri.parse(url))) {
                    pageReady = false;
                    mainLoadFailed = false;
                    errorPanel.setVisibility(View.GONE);
                    progress.setVisibility(View.VISIBLE);
                }
            }
            @Override public void onPageFinished(WebView view, String url) {
                progress.setVisibility(View.GONE);
                if (!mainLoadFailed) { pageReady = true; errorPanel.setVisibility(View.GONE); openWidgetSection(); }
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) showError();
            }
            @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
                if (request.isForMainFrame() && response.getStatusCode() >= 400) showError();
            }
            @Override public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                handler.cancel();
                showError();
            }
        });

        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::handleBack);
        }
        if (savedInstanceState == null || webView.restoreState(savedInstanceState) == null) {
            webView.loadUrl(SITE_URL);
        }
        if (WidgetScheduler.hasWidgets(this)) {
            WidgetRenderer.updateAll(this); WidgetScheduler.refresh(this);
        }
    }

    private void readWidgetIntent(Intent intent) {
        String section = intent.getStringExtra("widget_section");
        widgetSection = "schedule".equals(section) || "power".equals(section) ? section : "";
        String date = intent.getStringExtra("widget_date");
        widgetDate = date != null && date.matches("\\d{4}-\\d{2}-\\d{2}") ? date : "";
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent); setIntent(intent); readWidgetIntent(intent); openWidgetSection();
        WidgetRenderer.updateAll(this); WidgetScheduler.refresh(this);
    }

    private void openWidgetSection() {
        if (!pageReady || widgetSection.isEmpty() || webView == null || webView.getUrl() == null || !isInternal(Uri.parse(webView.getUrl()))) return;
        String section = widgetSection, date = widgetDate;
        widgetSection = "";
        String script = "(function(){const section=" + JSONObject.quote(section) + ",date=" + JSONObject.quote(date) + ";"
            + "function open(){if(section==='power'){const refresh=document.getElementById('power-refresh');if(!refresh||refresh.disabled)return false;"
            + "const button=Array.from(document.querySelectorAll('[data-power-date]')).find(b=>b.dataset.powerDate===date);if(button)button.click();"
            + "document.querySelector('.power-panel')?.scrollIntoView({block:'start'});return true;}"
            + "const loading=document.getElementById('loading');if(!loading||!loading.hidden)return false;"
            + "document.querySelector('[data-view=day]')?.click();document.getElementById('go-today')?.click();"
            + "document.getElementById('schedule')?.scrollIntoView({block:'start'});return true;}"
            + "if(!open()){const observer=new MutationObserver(()=>{if(open())observer.disconnect();});"
            + "observer.observe(document.documentElement,{childList:true,subtree:true,attributes:true});setTimeout(()=>observer.disconnect(),45000);}})();";
        webView.evaluateJavascript(script, null);
    }

    private boolean isInternal(Uri uri) {
        return "https".equalsIgnoreCase(uri.getScheme()) && SITE_HOST.equalsIgnoreCase(uri.getHost());
    }

    private void openExternal(Uri uri) {
        String scheme = uri.getScheme();
        if (!("https".equalsIgnoreCase(scheme) || "http".equalsIgnoreCase(scheme)
            || "tg".equalsIgnoreCase(scheme) || "mailto".equalsIgnoreCase(scheme)
            || "tel".equalsIgnoreCase(scheme))) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri));
        } catch (ActivityNotFoundException error) {
            Toast.makeText(this, "Не вдалося відкрити посилання", Toast.LENGTH_SHORT).show();
        }
    }

    private LinearLayout makeErrorPanel() {
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setGravity(Gravity.CENTER);
        panel.setPadding(dp(28), dp(28), dp(28), dp(28));
        panel.setBackgroundColor(SURFACE);
        TextView title = new TextView(this);
        title.setText("Не вдалося відкрити розклад");
        title.setTextSize(22);
        title.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        title.setTextColor(BRAND);
        title.setGravity(Gravity.CENTER);
        panel.addView(title);
        TextView description = new TextView(this);
        description.setText("Перевір підключення до інтернету та спробуй ще раз.");
        description.setTextSize(15);
        description.setTextColor(Color.rgb(100, 112, 102));
        description.setGravity(Gravity.CENTER);
        description.setPadding(0, dp(14), 0, dp(22));
        panel.addView(description);
        Button retry = new Button(this);
        retry.setText("Спробувати ще раз");
        retry.setAllCaps(false);
        retry.setTextColor(Color.WHITE);
        retry.setBackgroundTintList(ColorStateList.valueOf(BRAND));
        retry.setOnClickListener(view -> {
            mainLoadFailed = false;
            panel.setVisibility(View.GONE);
            webView.loadUrl(SITE_URL);
        });
        panel.addView(retry);
        panel.setVisibility(View.GONE);
        return panel;
    }

    private void showError() {
        mainLoadFailed = true;
        progress.setVisibility(View.GONE);
        errorPanel.setVisibility(View.VISIBLE);
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private void handleBack() {
        if (webView.canGoBack()) {
            errorPanel.setVisibility(View.GONE);
            webView.goBack();
        } else finish();
    }

    @Override public void onBackPressed() { handleBack(); }
    @Override protected void onSaveInstanceState(Bundle outState) {
        webView.saveState(outState);
        super.onSaveInstanceState(outState);
    }
    @Override protected void onPause() { webView.onPause(); super.onPause(); }
    @Override protected void onResume() { super.onResume(); if (webView != null) webView.onResume(); }
    @Override protected void onDestroy() {
        webView.stopLoading();
        ((FrameLayout) webView.getParent()).removeView(webView);
        webView.destroy();
        super.onDestroy();
    }
}
