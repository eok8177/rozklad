package ua.rozklad.group1437;

import android.appwidget.AppWidgetManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public final class WidgetEvents extends BroadcastReceiver {
    public static final String TICK = "ua.rozklad.group1437.WIDGET_TICK";
    public static final String REFRESH = "ua.rozklad.group1437.WIDGET_REFRESH";
    public static final String TODAY = "ua.rozklad.group1437.WIDGET_TODAY";
    public static final String TOMORROW = "ua.rozklad.group1437.WIDGET_TOMORROW";
    @Override public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        int id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, -1);
        if (id >= 0 && (TODAY.equals(action) || TOMORROW.equals(action))) {
            new WidgetStore(context).tomorrow(id, TOMORROW.equals(action));
        }
        WidgetScheduler.ensure(context);
        if (REFRESH.equals(action) || Intent.ACTION_BOOT_COMPLETED.equals(action) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
            WidgetScheduler.refresh(context);
        }
        WidgetRenderer.updateAll(context);
        WidgetScheduler.next(context);
    }
}
