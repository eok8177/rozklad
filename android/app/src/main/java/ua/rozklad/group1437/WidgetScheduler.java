package ua.rozklad.group1437;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import java.time.ZonedDateTime;

public final class WidgetScheduler {
    private static final int PERIODIC = 143701, MANUAL = 143702;
    public static boolean hasWidgets(Context context) {
        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        return manager.getAppWidgetIds(new ComponentName(context, ScheduleWidget.class)).length > 0
            || manager.getAppWidgetIds(new ComponentName(context, PowerWidget.class)).length > 0;
    }
    public static void ensure(Context context) {
        JobScheduler jobs = context.getSystemService(JobScheduler.class);
        if (!hasWidgets(context)) {
            jobs.cancel(PERIODIC); jobs.cancel(MANUAL);
            context.getSystemService(AlarmManager.class).cancel(tickIntent(context));
            return;
        }
        if (jobs.getPendingJob(PERIODIC) == null) {
            jobs.schedule(new JobInfo.Builder(PERIODIC, new ComponentName(context, WidgetRefreshService.class))
                .setPeriodic(15 * 60_000L).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true).build());
        }
        next(context);
    }
    public static void refresh(Context context) {
        if (!hasWidgets(context)) return;
        ensure(context);
        JobScheduler jobs = context.getSystemService(JobScheduler.class);
        if (jobs.getPendingJob(MANUAL) == null) {
            new WidgetStore(context).refreshing(true);
            jobs.schedule(new JobInfo.Builder(MANUAL, new ComponentName(context, WidgetRefreshService.class)).setOverrideDeadline(0).build());
        }
    }
    private static PendingIntent tickIntent(Context context) {
        return PendingIntent.getBroadcast(context, 143700,
            new Intent(context, WidgetEvents.class).setAction(WidgetEvents.TICK), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
    public static void next(Context context) {
        if (!hasWidgets(context)) return;
        WidgetStore store = new WidgetStore(context);
        long boundary = WidgetData.nextBoundary(ZonedDateTime.now(WidgetData.KYIV), store.timetable(), store.power()).toEpochMilli() + 1000;
        long when = Math.max(System.currentTimeMillis() + 30_000, boundary);
        context.getSystemService(AlarmManager.class).setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, when, tickIntent(context));
    }
}
