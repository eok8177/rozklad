package ua.rozklad.group1437;

import android.app.PendingIntent;
import android.app.ActivityOptions;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Build;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;
import android.graphics.Typeface;
import android.text.Layout;
import android.text.StaticLayout;
import android.text.TextPaint;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Locale;

public final class WidgetRenderer {
    private static final Locale UK = Locale.forLanguageTag("uk-UA");
    private static final DateTimeFormatter SHORT_DATE = DateTimeFormatter.ofPattern("dd.MM", UK);
    private static final DateTimeFormatter CLOCK = DateTimeFormatter.ofPattern("HH:mm", UK);
    private static final int[] ROW = { R.id.lesson_row_0, R.id.lesson_row_1, R.id.lesson_row_2, R.id.lesson_row_3 };
    private static final int[] START = { R.id.lesson_start_0, R.id.lesson_start_1, R.id.lesson_start_2, R.id.lesson_start_3 };
    private static final int[] END = { R.id.lesson_end_0, R.id.lesson_end_1, R.id.lesson_end_2, R.id.lesson_end_3 };
    private static final int[] TITLE = { R.id.lesson_title_0, R.id.lesson_title_1, R.id.lesson_title_2, R.id.lesson_title_3 };
    private static final int[] META = { R.id.lesson_meta_0, R.id.lesson_meta_1, R.id.lesson_meta_2, R.id.lesson_meta_3 };
    private static final int[] CELL = { R.id.power_cell_0, R.id.power_cell_1, R.id.power_cell_2, R.id.power_cell_3, R.id.power_cell_4, R.id.power_cell_5 };
    private static final int[] TIME = { R.id.power_time_0, R.id.power_time_1, R.id.power_time_2, R.id.power_time_3, R.id.power_time_4, R.id.power_time_5 };
    private static final int[] DURATION = { R.id.power_duration_0, R.id.power_duration_1, R.id.power_duration_2, R.id.power_duration_3, R.id.power_duration_4, R.id.power_duration_5 };
    private static final int[] GRID_ROW = { R.id.power_grid_row_0, R.id.power_grid_row_1, R.id.power_grid_row_2 };

    private static int textHeight(Context context, String text, float size, int width, boolean bold, int maxLines) {
        TextPaint paint = new TextPaint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        android.util.DisplayMetrics metrics = context.getResources().getDisplayMetrics();
        paint.setTextSize(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_SP, size, metrics));
        paint.setTypeface(bold ? Typeface.DEFAULT_BOLD : Typeface.DEFAULT);
        return (int) Math.ceil(StaticLayout.Builder.obtain(text, 0, text.length(), paint,
                Math.max(1, (int) (width * metrics.density))).setIncludePad(false).setMaxLines(maxLines)
            .setBreakStrategy(Layout.BREAK_STRATEGY_HIGH_QUALITY).setHyphenationFrequency(Layout.HYPHENATION_FREQUENCY_NONE)
            .build().getHeight() / metrics.density);
    }
    private static String lessonMeta(WidgetData.Entry entry, ZonedDateTime now) {
        return (entry.active(now) ? "Зараз" : entry.period.number + " пара")
            + (entry.location().isEmpty() ? "" : " · " + entry.location());
    }

    public static void updateAll(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        WidgetStore store = new WidgetStore(context);
        ZonedDateTime now = ZonedDateTime.now(WidgetData.KYIV);
        WidgetData.Timetable timetable = store.timetable();
        WidgetData.Power power = store.power();
        for (int id : manager.getAppWidgetIds(new ComponentName(context, ScheduleWidget.class))) {
            manager.updateAppWidget(id, schedule(context, id, manager.getAppWidgetOptions(id), store, timetable, now));
        }
        for (int id : manager.getAppWidgetIds(new ComponentName(context, PowerWidget.class))) {
            manager.updateAppWidget(id, power(context, id, manager.getAppWidgetOptions(id), store, power, now));
        }
    }
    private static int option(Bundle options, String key, int fallback) { int value = options.getInt(key, fallback); return value > 0 ? value : fallback; }
    private static int color(Context context, int id) { return context.getColor(id); }
    private static PendingIntent open(Context context, int id, String section, LocalDate date) {
        Intent intent = new Intent(context, MainActivity.class)
            .setAction("ua.rozklad.group1437.OPEN_" + section)
            .setData(Uri.parse("rozklad1437://widget/" + section + "/" + id))
            .putExtra("widget_section", section).putExtra("widget_date", date.toString())
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        Bundle launchOptions = null;
        if (Build.VERSION.SDK_INT >= 35) {
            launchOptions = ActivityOptions.makeBasic().setPendingIntentCreatorBackgroundActivityStartMode(
                ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED).toBundle();
        }
        return PendingIntent.getActivity(context, id * 10, intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE, launchOptions);
    }
    private static PendingIntent event(Context context, int id, String action, int request) {
        Intent intent = new Intent(context, WidgetEvents.class).setAction(action).addFlags(Intent.FLAG_RECEIVER_FOREGROUND)
            .setData(Uri.parse("rozklad1437://event/" + id + "/" + request)).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
        return PendingIntent.getBroadcast(context, id * 10 + request, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
    private static String checked(WidgetStore store, String type, ZonedDateTime now) {
        if (store.refreshing()) return "Оновлення…";
        long millis = store.checked(type);
        if (millis == 0) return "Натисни ↻";
        ZonedDateTime date = Instant.ofEpochMilli(millis).atZone(WidgetData.KYIV);
        String stamp = date.toLocalDate().equals(now.toLocalDate()) ? date.format(CLOCK) : date.format(DateTimeFormatter.ofPattern("dd.MM HH:mm", UK));
        boolean stale = store.failed(type) || System.currentTimeMillis() - millis > 25 * 60_000;
        return (stale ? "Збережено " : "Перевірено ") + stamp;
    }
    private static RemoteViews schedule(Context context, int id, Bundle options, WidgetStore store, WidgetData.Timetable data, ZonedDateTime now) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_schedule);
        views.setOnClickPendingIntent(R.id.widget_root, open(context, id, "schedule", now.toLocalDate()));
        views.setOnClickPendingIntent(R.id.widget_refresh, event(context, id, WidgetEvents.REFRESH, 1));
        views.setTextViewText(R.id.widget_checked, checked(store, WidgetStore.SCHEDULE, now));
        views.setTextViewText(R.id.schedule_date, now.format(DateTimeFormatter.ofPattern("EEE, d MMM", UK)) + (data == null ? " · Київ" : " · " + data.week(now.toLocalDate()) + "-й тиж."));
        views.setTextViewText(R.id.schedule_next, "");
        if (data == null) {
            views.setViewVisibility(R.id.schedule_rows, View.GONE); views.setViewVisibility(R.id.schedule_empty, View.VISIBLE);
            views.setTextViewText(R.id.schedule_empty, "Розклад ще не завантажено.\nНатисни ↻ для отримання даних.");
            return views;
        }
        List<WidgetData.Entry> entries = data.entries(now.toLocalDate());
        WidgetData.Entry next = data.next(now);
        if (entries.isEmpty()) {
            views.setViewVisibility(R.id.schedule_rows, View.GONE); views.setViewVisibility(R.id.schedule_empty, View.VISIBLE);
            String text = "Сьогодні без занять";
            if (next != null) text += "\n\nДалі: " + next.date.format(DateTimeFormatter.ofPattern("EEE, d MMM", UK)) + " · " + WidgetData.clock(next.period.start) + "\n" + next.lesson.subject + (next.location().isEmpty() ? "" : " · " + next.location());
            views.setTextViewText(R.id.schedule_empty, text);
            return views;
        }
        views.setViewVisibility(R.id.schedule_rows, View.VISIBLE); views.setViewVisibility(R.id.schedule_empty, View.GONE);
        int height = option(options, AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 230);
        int width = option(options, AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 240);
        int capacity = Math.min(4, entries.size());
        int focus = 0;
        for (int i = 0; i < entries.size(); i++) {
            if (entries.get(i).period.end > WidgetData.minute(now)) { focus = i; break; }
            focus = i;
        }
        int offset;
        // Reserve room for wrapped names using the actual Android font and font scale.
        while (true) {
            offset = Math.max(0, Math.min(focus - (capacity > 2 ? 1 : 0), entries.size() - capacity));
            int needed = 0;
            for (int i = offset; i < offset + capacity; i++) {
                WidgetData.Entry item = entries.get(i);
                needed = Math.max(needed, 5 + textHeight(context, item.lesson.subject, 10.5f, Math.max(60, width - 58), true, 6)
                    + textHeight(context, lessonMeta(item, now), 8.5f, Math.max(60, width - 58), false, 2));
            }
            if (capacity == 1 || needed * capacity <= height - 80) break;
            capacity--;
        }
        int shown = Math.min(capacity, entries.size() - offset);
        for (int slot = 0; slot < 4; slot++) {
            boolean visible = slot < shown;
            views.setViewVisibility(ROW[slot], visible ? View.VISIBLE : View.GONE);
            if (!visible) continue;
            WidgetData.Entry entry = entries.get(offset + slot);
            boolean active = entry.active(now), past = entry.period.end <= WidgetData.minute(now);
            views.setTextViewText(START[slot], WidgetData.clock(entry.period.start));
            views.setTextViewText(END[slot], WidgetData.clock(entry.period.end));
            views.setTextViewText(TITLE[slot], entry.lesson.subject);
            views.setTextViewText(META[slot], lessonMeta(entry, now));
            views.setInt(ROW[slot], "setBackgroundResource", active ? R.drawable.widget_row_active : R.drawable.widget_row);
            views.setTextColor(TITLE[slot], color(context, past ? R.color.widget_muted : R.color.widget_text));
            views.setTextColor(START[slot], color(context, active ? R.color.widget_accent : past ? R.color.widget_muted : R.color.widget_text));
            views.setTextColor(META[slot], color(context, active ? R.color.widget_accent : R.color.widget_muted));
        }
        if (entries.size() > shown) views.setTextViewText(R.id.schedule_next, "+" + (entries.size() - shown) + " пар у застосунку");
        else if (next != null) views.setTextViewText(R.id.schedule_next, "Далі " + (next.date.equals(now.toLocalDate()) ? "" : next.date.format(DateTimeFormatter.ofPattern("EEE", UK)) + " ") + WidgetData.clock(next.period.start));
        return views;
    }
    private static RemoteViews power(Context context, int id, Bundle options, WidgetStore store, WidgetData.Power feed, ZonedDateTime now) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_power);
        LocalDate today = now.toLocalDate(), selected = store.tomorrow(id) ? today.plusDays(1) : today;
        views.setOnClickPendingIntent(R.id.widget_root, open(context, id, "power", selected));
        views.setOnClickPendingIntent(R.id.widget_refresh, event(context, id, WidgetEvents.REFRESH, 1));
        views.setOnClickPendingIntent(R.id.power_today, event(context, id, WidgetEvents.TODAY, 2));
        views.setOnClickPendingIntent(R.id.power_tomorrow, event(context, id, WidgetEvents.TOMORROW, 3));
        views.setTextViewText(R.id.power_today, "Сьогодні " + today.format(SHORT_DATE));
        views.setTextViewText(R.id.power_tomorrow, "Завтра " + today.plusDays(1).format(SHORT_DATE));
        for (int button : new int[]{R.id.power_today, R.id.power_tomorrow}) {
            boolean active = button == R.id.power_tomorrow ? store.tomorrow(id) : !store.tomorrow(id);
            views.setInt(button, "setBackgroundResource", active ? R.drawable.widget_pill_selected : R.drawable.widget_pill);
            views.setTextColor(button, color(context, active ? R.color.widget_selected_text : R.color.widget_muted));
        }
        WidgetData.PowerDay current = feed == null ? null : feed.day(today);
        String status = "На сьогодні ще немає графіка";
        int statusColor = R.color.widget_muted;
        if (current != null) {
            WidgetData.Outage active = current.active(now), next = current.next(now);
            boolean stale = store.failed(WidgetStore.POWER) || System.currentTimeMillis() - store.checked(WidgetStore.POWER) > 25 * 60_000;
            String prefix = stale ? "Збережений: " : "За графіком: ";
            status = prefix + (active != null ? "без світла до " + WidgetData.clock(active.end)
                : next != null ? "світло до " + WidgetData.clock(next.start) : "світло до кінця дня");
            statusColor = active != null ? R.color.widget_warning : R.color.widget_accent;
        }
        views.setTextViewText(R.id.power_status, status); views.setTextColor(R.id.power_status, color(context, statusColor));
        String stamp = checked(store, WidgetStore.POWER, now);
        views.setTextViewText(R.id.widget_checked, stamp);
        WidgetData.PowerDay day = feed == null ? null : feed.day(selected);
        if (day == null || day.outages.isEmpty()) {
            views.setViewVisibility(R.id.power_grid, View.GONE); views.setViewVisibility(R.id.power_empty, View.VISIBLE);
            views.setTextViewText(R.id.power_empty, day != null ? "На цю дату відключень не заплановано."
                : feed == null ? "Графік ще не завантажено.\nНатисни ↻ для перевірки."
                : "Графік на " + (store.tomorrow(id) ? "завтра" : "сьогодні") + " ще не знайдено в каналі.");
            return views;
        }
        views.setViewVisibility(R.id.power_grid, View.VISIBLE); views.setViewVisibility(R.id.power_empty, View.GONE);
        int focus = 0;
        if (selected.equals(today)) for (int i = 0; i < day.outages.size(); i++) {
            if (day.outages.get(i).end > WidgetData.minute(now)) { focus = i; break; }
            focus = i;
        }
        int offset = Math.max(0, Math.min(focus - 1, day.outages.size() - CELL.length));
        int rowCount = Math.min(GRID_ROW.length, (day.outages.size() + 1) / 2);
        int height = option(options, AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 160);
        int width = option(options, AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 240);
        int cellWidth = Math.max(30, (width - 19) / 2);
        int cellHeight = Math.max(1, (height - 96 - 3 * (rowCount - 1)) / rowCount);
        float timeSize = width < 190 ? 10 : 11;
        boolean compact = cellHeight < textHeight(context, "23:00 – 24:00", timeSize, cellWidth, true, 2) + 20;
        for (int row = 0; row < GRID_ROW.length; row++) views.setViewVisibility(GRID_ROW[row], row < rowCount ? View.VISIBLE : View.GONE);
        for (int slot = 0; slot < CELL.length; slot++) {
            boolean visible = offset + slot < day.outages.size();
            views.setViewVisibility(CELL[slot], visible ? View.VISIBLE : View.INVISIBLE);
            if (!visible) continue;
            WidgetData.Outage outage = day.outages.get(offset + slot);
            boolean active = selected.equals(today) && WidgetData.minute(now) >= outage.start && WidgetData.minute(now) < outage.end;
            boolean past = selected.equals(today) && outage.end <= WidgetData.minute(now);
            WidgetData.Outage next = day.next(now);
            views.setTextViewText(TIME[slot], WidgetData.clock(outage.start) + " – " + WidgetData.clock(outage.end));
            views.setTextViewTextSize(TIME[slot], TypedValue.COMPLEX_UNIT_SP, timeSize);
            views.setTextViewText(DURATION[slot], (active ? "Зараз · " : next == outage ? "Далі · " : "") + WidgetData.duration(outage.end - outage.start));
            views.setViewVisibility(DURATION[slot], compact ? View.GONE : View.VISIBLE);
            views.setInt(CELL[slot], "setBackgroundResource", active ? R.drawable.widget_interval_active : R.drawable.widget_interval);
            views.setTextColor(TIME[slot], color(context, active ? R.color.widget_warning : past ? R.color.widget_muted : R.color.widget_text));
        }
        int hidden = Math.max(0, day.outages.size() - CELL.length);
        views.setTextViewText(R.id.widget_checked, stamp + (hidden > 0 ? " · +" + hidden + " інтерв. у застосунку" : " · " + WidgetData.duration(day.total())));
        return views;
    }
}
