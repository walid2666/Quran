package io.github.walid2666.quran;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

/** Schedules the next adhan (and pre-adhan alert) with AlarmManager so it fires while the app is closed. */
public final class AdhanScheduler {
    static PendingIntent pi(Context c, String action, int k) {
        Intent i = new Intent(c, AdhanReceiver.class).setAction(action).putExtra("k", k);
        return PendingIntent.getBroadcast(c, action.hashCode(), i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    public static void schedule(Context c) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        am.cancel(pi(c, "io.github.walid2666.quran.ADHAN", 0));
        am.cancel(pi(c, "io.github.walid2666.quran.PRE", 0));
        am.cancel(pi(c, "io.github.walid2666.quran.WIDGET", 0));
        if (!Prefs.ready(c)) return;
        long[] nx = Prefs.next(c);
        am.set(AlarmManager.RTC, nx[1] + 30000, pi(c, "io.github.walid2666.quran.WIDGET", 0));
        long now = System.currentTimeMillis();
        int pre = Prefs.cfg(c).optInt("pre", 0);
        long nextAdhan = -1, nextPre = -1; int ka = 0, kp = 0;
        for (int d = 0; d < 3 && nextAdhan < 0; d++) {
            long[] t = Prefs.times(c, d);
            for (int k = 0; k < 6; k++) {
                if (!Prefs.on(c, k)) continue;
                if (nextAdhan < 0 && t[k] > now + 1000) { nextAdhan = t[k]; ka = k; }
                if (pre > 0 && nextPre < 0 && t[k] - pre * 60000L > now + 1000) { nextPre = t[k] - pre * 60000L; kp = k; }
            }
        }
        if (nextAdhan > 0) set(c, am, nextAdhan, pi(c, "io.github.walid2666.quran.ADHAN", ka));
        if (nextPre > 0 && nextPre < nextAdhan + 1) set(c, am, nextPre, pi(c, "io.github.walid2666.quran.PRE", kp));
        QuranWidget.updateAll(c);
    }

    static void set(Context c, AlarmManager am, long at, PendingIntent p) {
        try {
            if (Build.VERSION.SDK_INT >= 31 && !am.canScheduleExactAlarms()) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, p);
            } else if (Build.VERSION.SDK_INT >= 23) {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, p);
            } else {
                am.setExact(AlarmManager.RTC_WAKEUP, at, p);
            }
        } catch (SecurityException e) {
            am.set(AlarmManager.RTC_WAKEUP, at, p);
        }
    }
}
