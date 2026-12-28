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
        boolean okSync = false, quiet = false;
        try {
            String d = u == null ? null : u.getQueryParameter("d");
            if (d != null) {
                JSONObject o = new JSONObject(new String(Base64.decode(d, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING), "UTF-8"));
                quiet = o.optInt("q", 0) == 1;
                Prefs.save(this, o);
                if (Prefs.adhan(this)) Health.ensureVoices(this);
                AdhanScheduler.schedule(this);
                okSync = true;
            }
        } catch (Exception e) { okSync = false; }
        if (quiet) { finish(); return; } // a new city on its way to the widgets: nothing to say or ask
        Toast.makeText(this, okSync ? Prefs.texts(this).synced() : Prefs.texts(this).notSynced(), Toast.LENGTH_LONG).show();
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
        if (Build.VERSION.SDK_INT >= 31 && !am.canScheduleExactAlarms()) {
            Toast.makeText(this, Prefs.texts(this).allowExact(), Toast.LENGTH_LONG).show();
            try { startActivity(new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + getPackageName()))); } catch (Exception ignored) { }
        }
        finish();
    }
}
