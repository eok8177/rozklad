package ua.rozklad.group1437;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.AtomicFile;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/** A separate private native cache; WebView does not need to be running. */
public final class WidgetStore {
    public static final String BASE = "https://rozklad-143-7.eok8177.chatgpt.site/";
    public static final String SCHEDULE = "schedule", POWER = "power";
    private static final Object CACHE_LOCK = new Object();
    private final Context context;
    private final SharedPreferences state;
    public WidgetStore(Context context) {
        this.context = context.getApplicationContext();
        state = this.context.getSharedPreferences("widget_state", Context.MODE_PRIVATE);
    }
    private AtomicFile file(String type) { return new AtomicFile(new File(context.getFilesDir(), "widget_" + type + ".json")); }
    private String read(String type) {
        synchronized (CACHE_LOCK) {
            try { return new String(file(type).readFully(), StandardCharsets.UTF_8); }
            catch (Exception unavailable) { return null; }
        }
    }
    public WidgetData.Timetable timetable() {
        try { String json = read(SCHEDULE); return json == null ? null : WidgetData.timetable(json); }
        catch (Exception invalid) { return null; }
    }
    public WidgetData.Power power() {
        try { String json = read(POWER); return json == null ? null : WidgetData.power(json); }
        catch (Exception invalid) { return null; }
    }
    public long checked(String type) { return state.getLong(type + "_checked", 0); }
    public boolean failed(String type) { return state.getBoolean(type + "_failed", false); }
    public boolean tomorrow(int id) { return state.getBoolean("tomorrow_" + id, false); }
    public void tomorrow(int id, boolean enabled) { state.edit().putBoolean("tomorrow_" + id, enabled).apply(); }
    public void forget(int id) { state.edit().remove("tomorrow_" + id).apply(); }
    public boolean refreshing() { return state.getBoolean("refreshing", false) && System.currentTimeMillis() - state.getLong("refresh_started", 0) < 100_000; }
    public void refreshing(boolean enabled) {
        state.edit().putBoolean("refreshing", enabled).putLong("refresh_started", enabled ? System.currentTimeMillis() : 0).apply();
    }
    private String fetch(String path) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL(BASE + path).openConnection();
        connection.setConnectTimeout(10000); connection.setReadTimeout(30000);
        connection.setUseCaches(false); connection.setRequestProperty("Accept", "application/json");
        connection.setRequestProperty("User-Agent", "Rozklad1437/1.2 (Android; AppWidget)");
        connection.setRequestProperty("Cache-Control", "no-cache");
        try {
            if (connection.getResponseCode() != 200) throw new java.io.IOException("Feed unavailable");
            try (InputStream input = connection.getInputStream(); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                byte[] buffer = new byte[8192]; int size;
                while ((size = input.read(buffer)) != -1) {
                    if (Thread.currentThread().isInterrupted()) throw new java.io.InterruptedIOException();
                    output.write(buffer, 0, size);
                    if (output.size() > 1024 * 1024) throw new java.io.IOException("Feed too large");
                }
                return new String(output.toByteArray(), StandardCharsets.UTF_8);
            }
        } finally { connection.disconnect(); }
    }
    private void update(String type, String path) {
        try {
            String json = fetch(path);
            if (SCHEDULE.equals(type)) WidgetData.timetable(json); else WidgetData.power(json);
            if (Thread.currentThread().isInterrupted()) throw new java.io.InterruptedIOException();
            synchronized (CACHE_LOCK) {
                AtomicFile target = file(type);
                FileOutputStream output = null;
                try {
                    output = target.startWrite(); output.write(json.getBytes(StandardCharsets.UTF_8)); target.finishWrite(output);
                } catch (Exception failure) {
                    if (output != null) target.failWrite(output);
                    throw failure;
                }
            }
            state.edit().putLong(type + "_checked", System.currentTimeMillis()).putBoolean(type + "_failed", false).apply();
        } catch (Exception unavailable) {
            state.edit().putBoolean(type + "_failed", true).apply();
        }
    }
    public void refresh() {
        refreshing(true);
        try {
            update(SCHEDULE, "schedule.json");
            if (!Thread.currentThread().isInterrupted()) update(POWER, "api/power-queue-4");
        } finally { refreshing(false); }
    }
}
