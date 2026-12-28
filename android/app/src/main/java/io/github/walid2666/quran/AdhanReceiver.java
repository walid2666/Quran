package io.github.walid2666.quran;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.os.Build;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

/** Fires at prayer time (starts the adhan service), before it (short alert), and after boot/time changes (reschedules). */
public class AdhanReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent in) {
        String a = in.getAction() == null ? "" : in.getAction();
        int k = in.getIntExtra("k", 0);
        if (a.endsWith(".TICK")) { Widgets.refresh(c); return; }
        if (a.endsWith(".WIDGET")) { AdhanScheduler.schedule(c); return; }
        if (a.endsWith(".ADHAN")) {
            boolean muted = Prefs.cfg(c).optInt("ex", 0) == 1;
            if (!muted) {
                Intent s = new Intent(c, AdhanService.class).putExtra("k", k);
                try { ContextCompat.startForegroundService(c, s); } catch (Exception e) { loud(c, k); }
            }
        } else if (a.endsWith(".PRE")) {
            if (Prefs.cfg(c).optInt("ex", 0) != 1) {
                int pre = Prefs.cfg(c).optInt("pre", 0);
                notify(c, k, Prefs.texts(c).adhanSoon(k, pre));
            }
        }
        AdhanScheduler.schedule(c);
    }

    /** Fallback when Android refuses to start the adhan player: a notification that rings with the alarm sound. */
    static void loud(Context c, int k) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel("adhan_fb", Prefs.texts(c).channelBackup(), NotificationManager.IMPORTANCE_HIGH);
            ch.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM), new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build());
            nm.createNotificationChannel(ch);
        }
        PendingIntent open = PendingIntent.getActivity(c, 1, new Intent(c, LauncherActivity.class), PendingIntent.FLAG_IMMUTABLE);
        nm.notify(100, new NotificationCompat.Builder(c, "adhan_fb").setSmallIcon(R.drawable.ic_notification_icon)
                .setContentTitle(Prefs.texts(c).adhanNow(k)).setContentText(Prefs.cfg(c).optString("lb", ""))
                .setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM))
                .setCategory(NotificationCompat.CATEGORY_ALARM).setPriority(NotificationCompat.PRIORITY_HIGH)
                .setContentIntent(open).setAutoCancel(true).build());
    }

    static void notify(Context c, int k, String text) {
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26) nm.createNotificationChannel(new NotificationChannel("pre", Prefs.texts(c).channelBefore(), NotificationManager.IMPORTANCE_HIGH));
        PendingIntent open = PendingIntent.getActivity(c, 1, new Intent(c, LauncherActivity.class), PendingIntent.FLAG_IMMUTABLE);
        nm.notify(200 + k, new NotificationCompat.Builder(c, "pre").setSmallIcon(R.drawable.ic_notification_icon)
                .setContentTitle(text).setContentText(Prefs.cfg(c).optString("lb", "")).setContentIntent(open).setAutoCancel(true).build());
    }
}
