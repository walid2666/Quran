package io.github.walid2666.quran;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

/** Fires at prayer time (starts the adhan service), before it (short alert), and after boot/time changes (reschedules). */
public class AdhanReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent in) {
        String a = in.getAction() == null ? "" : in.getAction();
        int k = in.getIntExtra("k", 0);
        if (a.endsWith(".ADHAN")) {
            boolean muted = Prefs.cfg(c).optInt("ex", 0) == 1;
            Intent s = new Intent(c, AdhanService.class).putExtra("k", k).putExtra("silent", muted);
            try { ContextCompat.startForegroundService(c, s); } catch (Exception e) { notify(c, k, "حان الآن موعد أذان " + Prefs.NAMES[k]); }
        } else if (a.endsWith(".PRE")) {
            int pre = Prefs.cfg(c).optInt("pre", 0);
            notify(c, k, "بعد " + pre + " دقائق يحين أذان " + Prefs.NAMES[k]);
        }
        AdhanScheduler.schedule(c);
    }

    static void notify(Context c, int k, String text) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26) nm.createNotificationChannel(new NotificationChannel("pre", "تنبيه قبل الأذان", NotificationManager.IMPORTANCE_HIGH));
        PendingIntent open = PendingIntent.getActivity(c, 1, new Intent(c, LauncherActivity.class), PendingIntent.FLAG_IMMUTABLE);
        nm.notify(200 + k, new NotificationCompat.Builder(c, "pre").setSmallIcon(R.drawable.ic_notification_icon)
                .setContentTitle(text).setContentText(Prefs.cfg(c).optString("lb", "")).setContentIntent(open).setAutoCancel(true).build());
    }
}
