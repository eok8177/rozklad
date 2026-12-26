package ua.rozklad.group1437;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.os.Bundle;

public final class PowerWidget extends AppWidgetProvider {
    @Override public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        WidgetRenderer.updateAll(context); WidgetScheduler.refresh(context);
    }
    @Override public void onEnabled(Context context) { WidgetScheduler.ensure(context); }
    @Override public void onDisabled(Context context) { WidgetScheduler.ensure(context); }
    @Override public void onDeleted(Context context, int[] ids) { for (int id : ids) new WidgetStore(context).forget(id); }
    @Override public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, Bundle options) {
        WidgetRenderer.updateAll(context);
    }
}
