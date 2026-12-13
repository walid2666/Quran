package io.github.walid2666.quran;

import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.app.NotificationCompat;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Calendar;

/** Keeps the adhan healthy: warns when exact alarms are not allowed, and re-downloads missing adhan voices. */
public final class Health {
    public static boolean exactOk(Context c) {
        if (Build.VERSION.SDK_INT < 31) return true;
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        return am.canScheduleExactAlarms();
    }

    static boolean anyOn(Context c) {
        for (int k = 0; k < 6; k++) if (Prefs.on(c, k)) return true;
        return false;
    }

    public static Intent exactSettings(Context c) {
        if (Build.VERSION.SDK_INT >= 31) return new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + c.getPackageName()));
        return new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + c.getPackageName()));
    }

    /** Called when the app opens: at most one warning a day while exact alarms are blocked. */
    public static void check(Context c) {
        if (!Prefs.ready(c)) return;
        ensureVoices(c);
        if (!anyOn(c) || exactOk(c)) return;
        int today = Calendar.getInstance().get(Calendar.DAY_OF_YEAR);
        if (Prefs.sp(c).getInt("warnDay", -1) == today) return;
        Prefs.sp(c).edit().putInt("warnDay", today).apply();
        NotificationManager nm = (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= 26) nm.createNotificationChannel(new NotificationChannel("setup", "إعداد الأذان", NotificationManager.IMPORTANCE_DEFAULT));
        PendingIntent pi = PendingIntent.getActivity(c, 9, exactSettings(c).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE);
        nm.notify(300, new NotificationCompat.Builder(c, "setup").setSmallIcon(R.drawable.ic_notification_icon)
                .setContentTitle("الأذان قد يتأخر أو يأتي بلا صوت")
                .setContentText("اضغط هنا واسمح للتطبيق بـ«المنبهات والتذكيرات»")
                .setStyle(new NotificationCompat.BigTextStyle().bigText("أندرويد يمنع الأذان في وقته بالضبط حتى تسمح للتطبيق بـ«المنبهات والتذكيرات». اضغط هنا وفعّل الخيار."))
                .setContentIntent(pi).setAutoCancel(true).build());
    }

    /** Re-downloads the chosen adhan voices if they are missing (e.g. the first download failed). */
    public static void ensureVoices(Context c) {
        JSONObject o = Prefs.cfg(c);
        download(c, o.optString("r", ""), "adhan.mp3");
        download(c, o.optString("fj", ""), "adhan_fajr.mp3");
    }

    static void download(Context c, final String url, final String name) {
        final Context app = c.getApplicationContext();
        final File f = new File(app.getFilesDir(), name);
        if (url.isEmpty() || (f.exists() && f.length() > 10000 && url.equals(Prefs.sp(app).getString("url_" + name, "")))) return;
        new Thread(() -> {
            for (int attempt = 0; attempt < 3; attempt++) {
                try {
                    HttpURLConnection con = (HttpURLConnection) new URL(url).openConnection();
                    con.setConnectTimeout(15000); con.setReadTimeout(30000);
                    File tmp = new File(app.getFilesDir(), name + ".part");
                    try (InputStream in = con.getInputStream(); FileOutputStream out = new FileOutputStream(tmp)) {
                        byte[] buf = new byte[16384]; int n;
                        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                    }
                    if (tmp.length() > 10000 && tmp.renameTo(f)) { Prefs.sp(app).edit().putString("url_" + name, url).apply(); return; }
                } catch (Exception ignored) { }
                try { Thread.sleep(5000L * (attempt + 1)); } catch (InterruptedException e) { return; }
            }
        }).start();
    }

    /** «بعد ١٥ دقيقة» with correct Arabic number agreement. */
    public static String minutes(int m) {
        if (m == 1) return "دقيقة واحدة";
        if (m == 2) return "دقيقتين";
        return QuranWidget.digits(String.valueOf(m)) + (m >= 3 && m <= 10 ? " دقائق" : " دقيقة");
    }
}
