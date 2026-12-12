package io.github.walid2666.quran;

import android.Manifest;
import android.app.Activity;
import android.app.AlarmManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.util.Base64;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Receives prayer settings from the web app through quranapp://sync?d=BASE64URL(JSON),
 * saves them, downloads the chosen adhan voices and schedules the alarms.
 */
public class SyncActivity extends Activity {
    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        Uri u = getIntent().getData();
        boolean okSync = false;
        try {
            String d = u == null ? null : u.getQueryParameter("d");
            if (d != null) {
                JSONObject o = new JSONObject(new String(Base64.decode(d, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING), "UTF-8"));
                JSONObject old = Prefs.cfg(this);
                Prefs.sp(this).edit().putString("cfg", o.toString()).apply();
                download(o.optString("r", ""), old.optString("r", ""), "adhan.mp3");
                download(o.optString("fj", ""), old.optString("fj", ""), "adhan_fajr.mp3");
                AdhanScheduler.schedule(this);
                okSync = true;
            }
        } catch (Exception e) { okSync = false; }
        Toast.makeText(this, okSync ? "تم تفعيل الأذان في التطبيق، وسيعمل حتى وهو مغلق" : "تعذّر حفظ إعدادات الأذان", Toast.LENGTH_LONG).show();
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 7);
            return;
        }
        askExact();
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] p, int[] r) { askExact(); }

    private void askExact() {
        AlarmManager am = (AlarmManager) getSystemService(ALARM_SERVICE);
        if (Build.VERSION.SDK_INT >= 31 && !am.canScheduleExactAlarms() && !Prefs.sp(this).getBoolean("askedExact", false)) {
            Prefs.sp(this).edit().putBoolean("askedExact", true).apply();
            Toast.makeText(this, "اسمح للتطبيق بضبط المنبّهات ليأتي الأذان في وقته بالضبط", Toast.LENGTH_LONG).show();
            try { startActivity(new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + getPackageName()))); } catch (Exception ignored) { }
        }
        finish();
    }

    private void download(final String url, String oldUrl, final String name) {
        final File f = new File(getFilesDir(), name);
        if (url.isEmpty() || (url.equals(oldUrl) && f.exists() && f.length() > 10000)) return;
        new Thread(() -> {
            try {
                HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                c.setConnectTimeout(15000); c.setReadTimeout(30000);
                File tmp = new File(getFilesDir(), name + ".part");
                try (InputStream in = c.getInputStream(); FileOutputStream out = new FileOutputStream(tmp)) {
                    byte[] buf = new byte[16384]; int n;
                    while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                }
                if (tmp.length() > 10000) tmp.renameTo(f);
            } catch (Exception ignored) { }
        }).start();
    }
}
