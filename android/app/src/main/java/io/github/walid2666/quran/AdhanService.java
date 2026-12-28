package io.github.walid2666.quran;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.IBinder;

import androidx.core.app.NotificationCompat;

import java.io.File;

/** Plays the full adhan with a notification that has a Stop button. */
public class AdhanService extends Service {
    private MediaPlayer mp;

    @Override public IBinder onBind(Intent i) { return null; }

    @Override
    public int onStartCommand(Intent in, int flags, int id) {
        if (in != null && "stop".equals(in.getAction())) { stopAll(); return START_NOT_STICKY; }
        int k = in == null ? 0 : in.getIntExtra("k", 0);
        boolean silent = in != null && in.getBooleanExtra("silent", false);
        Texts t = Prefs.texts(this);
        NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel("adhan", t.channelAdhan(), NotificationManager.IMPORTANCE_HIGH);
            ch.setSound(null, null);
            nm.createNotificationChannel(ch);
        }
        PendingIntent stop = PendingIntent.getService(this, 2, new Intent(this, AdhanService.class).setAction("stop"), PendingIntent.FLAG_IMMUTABLE);
        PendingIntent open = PendingIntent.getActivity(this, 1, new Intent(this, LauncherActivity.class), PendingIntent.FLAG_IMMUTABLE);
        Notification n = new NotificationCompat.Builder(this, "adhan").setSmallIcon(R.drawable.ic_notification_icon)
                .setContentTitle(t.adhanNow(k)).setContentText(Prefs.cfg(this).optString("lb", ""))
                .setContentIntent(open).setDeleteIntent(stop).addAction(0, t.stopAdhan(), stop)
                .setCategory(NotificationCompat.CATEGORY_ALARM).setPriority(NotificationCompat.PRIORITY_HIGH).setOngoing(!silent).build();
        if (Build.VERSION.SDK_INT >= 29) startForeground(100, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        else startForeground(100, n);
        if (silent) { stopForeground(false); nm.notify(101, n); stopSelf(); return START_NOT_STICKY; }
        try {
            File f = new File(getFilesDir(), k == 0 ? "adhan_fajr.mp3" : "adhan.mp3");
            Uri u = f.exists() && f.length() > 10000 ? Uri.fromFile(f) : RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
            mp = new MediaPlayer();
            mp.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build());
            mp.setDataSource(this, u);
            mp.setOnCompletionListener(x -> stopAll());
            mp.prepare();
            mp.start();
        } catch (Exception e) { stopAll(); }
        return START_NOT_STICKY;
    }

    private void stopAll() {
        try { if (mp != null) { mp.stop(); mp.release(); } } catch (Exception ignored) { }
        mp = null;
        stopForeground(true);
        stopSelf();
    }

    @Override public void onDestroy() { stopAll(); super.onDestroy(); }
}
