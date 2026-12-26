package ua.rozklad.group1437;

import android.app.job.JobParameters;
import android.app.job.JobService;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;

public final class WidgetRefreshService extends JobService {
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final Map<Integer, Future<?>> tasks = new HashMap<>();
    @Override public boolean onStartJob(JobParameters parameters) {
        tasks.put(parameters.getJobId(), executor.submit(() -> {
            try {
                WidgetStore store = new WidgetStore(this);
                store.refreshing(true); WidgetRenderer.updateAll(this);
                store.refresh(); WidgetRenderer.updateAll(this); WidgetScheduler.next(this);
            } finally { jobFinished(parameters, false); }
        }));
        return true;
    }
    @Override public boolean onStopJob(JobParameters parameters) {
        Future<?> task = tasks.remove(parameters.getJobId());
        if (task != null) task.cancel(true);
        new WidgetStore(this).refreshing(false);
        return true;
    }
    @Override public void onDestroy() { executor.shutdownNow(); super.onDestroy(); }
}
