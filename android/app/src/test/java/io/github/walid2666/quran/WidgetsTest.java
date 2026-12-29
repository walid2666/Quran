package io.github.walid2666.quran;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

import android.app.Activity;
import android.app.AlarmManager;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.widget.Chronometer;
import android.widget.FrameLayout;
import android.widget.RemoteViews;

import org.junit.Before;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.Robolectric;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;
import org.robolectric.shadows.ShadowAlarmManager;
import org.robolectric.Shadows;

import java.io.File;
import java.io.FileOutputStream;
import java.util.Calendar;
import java.util.TimeZone;

/** Puts every widget on a pretend home screen. With -Dwidgets.out=FOLDER it also saves what they look like. */
@RunWith(RobolectricTestRunner.class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk = 34, application = android.app.Application.class, qualifiers = "w411dp-h891dp-xxhdpi")
public class WidgetsTest {
    private Context c;
    private Activity host;

    @Before
    public void setUp() {
        TimeZone.setDefault(TimeZone.getTimeZone("Africa/Cairo"));
        java.util.Locale.setDefault(java.util.Locale.US);
        c = RuntimeEnvironment.getApplication();
        host = Robolectric.buildActivity(Activity.class).setup().get();
        config("");
    }

    private void config(String more) {
        Prefs.sp(c).edit().putString("cfg", "{\"la\":30.0444,\"lo\":31.2357,\"lb\":\"Cairo\",\"fa\":19.5,\"ia\":17.5,\"im\":0,\"as\":1" + more + "}").commit();
    }

    private static long at(int day, int h, int m) {
        Calendar q = Calendar.getInstance();
        q.clear();
        q.set(2026, 11, day, h, m, 20);
        return q.getTimeInMillis();
    }

    private View show(RemoteViews v, int w, int h) {
        float den = c.getResources().getDisplayMetrics().density;
        FrameLayout f = new FrameLayout(host);
        View x = v.apply(host, f);
        f.addView(x);
        f.measure(View.MeasureSpec.makeMeasureSpec(Math.round(w * den), View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(Math.round(h * den), View.MeasureSpec.EXACTLY));
        f.layout(0, 0, f.getMeasuredWidth(), f.getMeasuredHeight());
        return f;
    }

    private static void save(String name, Bitmap b) throws Exception {
        String dir = System.getProperty("widgets.out", "");
        if (dir.isEmpty()) return;
        new File(dir).mkdirs();
        try (FileOutputStream o = new FileOutputStream(new File(dir, name + ".png"))) { b.compress(Bitmap.CompressFormat.PNG, 100, o); }
    }

    private static Bitmap shot(View f) {
        Bitmap b = Bitmap.createBitmap(f.getWidth(), f.getHeight(), Bitmap.Config.ARGB_8888);
        f.draw(new Canvas(b));
        return b;
    }

    private void each(String tag, long now, float kw, float kh) throws Exception {
        for (Widgets.Base b : Widgets.LIST) {
            WidgetData d = WidgetData.at(c, now, tag.startsWith("x") != Widgets.en(c, b, 0)); // x: in the other language
            int[] n = WidgetArt.size(b.design());
            int w = Math.round(n[0] * kw), h = Math.round(n[1] * kh);
            View f = show(Widgets.one(c, b.design(), d, w, h), w, h);
            Chronometer k = f.findViewById(R.id.wCount);
            boolean dates = b.design().equals("moon") || b.design().equals("leaf") || b.design().equals("mini") || b.design().equals("marble"); // no countdown on these
            assertEquals(b.design(), !dates, k.getVisibility() == View.VISIBLE);
            if (!dates) {
                assertTrue(k.isCountDown());
                assertTrue(b.design() + " clock inside", k.getLeft() >= 0 && k.getRight() <= f.getWidth() && k.getTop() >= 0 && k.getBottom() <= f.getHeight());
                // the clock counts from the real time, the picture is of a pretend one: show the pretend one
                k.stop();
                k.setText(d.countdown());
                f.measure(View.MeasureSpec.makeMeasureSpec(f.getWidth(), View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(f.getHeight(), View.MeasureSpec.EXACTLY));
                f.layout(0, 0, f.getMeasuredWidth(), f.getMeasuredHeight());
            }
            save(tag + "-" + b.design(), shot(f));
        }
    }

    @Test
    public void everyWidgetDrawsAtEveryTimeOfDay() throws Exception {
        int[][] times = {{2, 0}, {6, 0}, {9, 30}, {13, 0}, {15, 40}, {17, 30}, {23, 10}};
        int[] next = {0, 2, 2, 3, 4, 5, 0};
        for (int i = 0; i < times.length; i++) {
            assertEquals(next[i], WidgetData.at(c, at(28, times[i][0], times[i][1])).next);
            each("ar" + times[i][0], at(28, times[i][0], times[i][1]), 1, 1);
        }
    }

    @Test
    public void english() throws Exception { config(",\"en\":1"); each("en", at(29, 15, 40), 1, 1); }

    @Test
    public void theOtherLanguage() throws Exception { each("x", at(29, 17, 30), 1, 1); }

    @Test
    public void otherSizes() throws Exception { each("tall", at(30, 15, 40), 1, 1.5f); each("wide", at(31, 15, 40), 1.4f, 1); each("small", at(27, 15, 40), .75f, .9f); }

    @Test
    public void beforeTheCityIsChosen() throws Exception { Prefs.sp(c).edit().clear().commit(); each("new", at(28, 15, 40), 1, 1); java.util.Locale.setDefault(new java.util.Locale("ar", "EG")); each("newar", at(28, 15, 40), 1, 1); }

    @Test
    public void aWidgetNeverAsksForACity() {
        Prefs.sp(c).edit().clear().commit();
        String[][] places = {{"Africa/Cairo", "Cairo", "القاهرة", "30.05"}, {"Asia/Riyadh", "Riyadh", "الرياض", "24.633"}, {"Asia/Calcutta", "Kolkata", "كالكتا", "22.533"}, {"America/New_York", "New York", "نيويورك", "40.714"}, {"Asia/Almaty", "Almaty", "ألماتي", "43.25"}};
        for (String[] p : places) {
            TimeZone.setDefault(TimeZone.getTimeZone(p[0]));
            assertEquals(p[1], WidgetData.now(c, true).guess);
            assertEquals(p[2], WidgetData.now(c, false).guess);
            assertEquals(Double.parseDouble(p[3]), Prefs.place(c).optDouble("la"), 0);
            WidgetData d = WidgetData.now(c, true);
            assertTrue(p[0], d.nextAt > d.now && d.nextAt - d.now < 12 * 3600000L);
        }
        // a zone that names no city: the phone's country, or else Cairo
        TimeZone.setDefault(TimeZone.getTimeZone("GMT+04:00"));
        java.util.Locale.setDefault(new java.util.Locale("ar", "AE"));
        assertEquals("Dubai", WidgetData.now(c, true).guess);
        // it switches nothing on, and ends once the app sends the person's own place
        assertTrue(!Prefs.ready(c) && !Prefs.adhan(c));
        config("");
        assertEquals(null, WidgetData.now(c, true).guess);
    }

    @Test
    public void samplesForTheWidgetList() throws Exception {
        for (String lang : new String[]{"ar", "en"}) {
            config(lang.equals("en") ? ",\"en\":1" : "");
            for (Widgets.Base b : Widgets.LIST) {
                WidgetData d = WidgetData.sample(c, Widgets.en(c, b, 0));
                assertEquals("1:23:23", d.countdown());
                int[] n = WidgetArt.size(b.design());
                save("pv-" + lang + "-" + b.design(), new WidgetArt(c, d, true).draw(b.design(), n[0], n[1], 2));
                assertNotNull(c.getPackageManager().getReceiverInfo(new ComponentName(c, b.getClass()), 0));
            }
        }
    }

    @Test
    public void datesAndMoon() {
        WidgetData d = WidgetData.at(c, at(28, 15, 40));
        assertEquals(19, d.hd); assertEquals(6, d.hm); assertEquals(1448, d.hy);
        assertEquals(19, d.moonAge(), 1); // full moon was on 24 December 2026
    }

    @Test
    public void redrawIsPlannedOnlyWhileAWidgetIsOnTheHomeScreen() {
        ShadowAlarmManager am = Shadows.shadowOf((AlarmManager) c.getSystemService(Context.ALARM_SERVICE));
        Widgets.refresh(c);
        assertEquals(0, am.getScheduledAlarms().size());
        int id = Shadows.shadowOf(AppWidgetManager.getInstance(c)).createWidget(Widgets.Sky.class, R.layout.widget_wait);
        Bundle o = new Bundle();
        o.putInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 360); o.putInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 180);
        o.putInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, 700); o.putInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 100);
        AppWidgetManager.getInstance(c).updateAppWidgetOptions(id, o);
        Widgets.refresh(c);
        assertEquals(2, am.getScheduledAlarms().size());
    }

    @Test
    public void eachWidgetKeepsItsOwnLanguage() {
        Widgets.Base board = null, sky = null;
        for (Widgets.Base b : Widgets.LIST) { if (b.design().equals("board")) board = b; if (b.design().equals("sky")) sky = b; }
        assertTrue(Widgets.en(c, board, 5)); // English from the start, though the app is Arabic
        assertTrue(!Widgets.en(c, sky, 6));
        WidgetLang w = Robolectric.buildActivity(WidgetLang.class, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, 6)).setup().get();
        android.app.AlertDialog q = (android.app.AlertDialog) org.robolectric.shadows.ShadowDialog.getLatestDialog();
        assertEquals(2, q.getListView().getCheckedItemPosition());
        Shadows.shadowOf(q.getListView()).performItemClick(1);
        Shadows.shadowOf(android.os.Looper.getMainLooper()).idle();
        assertEquals(Activity.RESULT_OK, Shadows.shadowOf(w).getResultCode());
        assertTrue(w.isFinishing());
        assertTrue(Widgets.en(c, sky, 6) && !Widgets.en(c, sky, 7));
        sky.onDeleted(c, new int[]{6});
        assertTrue(!Widgets.en(c, sky, 6));
    }

    @Test
    public void aCitySentByItselfReachesTheWidgetsAndLeavesTheAdhanAlone() throws Exception {
        ShadowAlarmManager am = Shadows.shadowOf((AlarmManager) c.getSystemService(Context.ALARM_SERVICE));
        String place = "\"la\":31.2,\"lo\":29.9,\"fa\":19.5,\"ia\":17.5,\"im\":0,\"as\":1";
        Prefs.sp(c).edit().clear().commit();
        assertTrue(opening().contains("&w=1&s=0&t="));
        sync("{" + place + ",\"q\":1}");
        assertTrue(Prefs.ready(c) && !Prefs.adhan(c));
        assertEquals(0, am.getScheduledAlarms().size());
        assertEquals(null, org.robolectric.shadows.ShadowToast.getLatestToast());
        assertTrue(opening().contains("&w=1&s=1&t=") && opening().endsWith("#prayer"));
        sync("{" + place + "}"); // the person switches the adhan on
        assertTrue(Prefs.adhan(c));
        assertEquals(1, am.getScheduledAlarms().size());
        assertNotNull(org.robolectric.shadows.ShadowToast.getLatestToast());
        sync("{" + place.replace("31.2", "24.1") + ",\"q\":1}"); // a new city later: the adhan stays on and moves with it
        assertTrue(Prefs.adhan(c));
        assertEquals(24.1, Prefs.cfg(c).optDouble("la"), 0);
        assertTrue(opening().contains("&s=2&t="));
    }

    private void sync(String json) throws Exception {
        String d = android.util.Base64.encodeToString(json.getBytes("UTF-8"), android.util.Base64.URL_SAFE | android.util.Base64.NO_WRAP | android.util.Base64.NO_PADDING);
        Robolectric.buildActivity(SyncActivity.class, new Intent(Intent.ACTION_VIEW, Uri.parse("quranapp://sync?d=" + d))).create();
    }

    private String opening() {
        return LauncherActivity.stamp(c, Uri.parse(c.getString(R.string.launchUrl) + "#prayer")).toString();
    }

    @Test
    public void tapOpensTheRightPage() {
        View f = show(Widgets.one(c, "moon", WidgetData.at(c, at(28, 15, 40)), 164, 164), 164, 164);
        f.findViewById(R.id.wRoot).performClick();
        Intent i = Shadows.shadowOf(RuntimeEnvironment.getApplication()).getNextStartedActivity();
        assertEquals("hijri", Uri.parse(i.getDataString()).getFragment());
        // while the city is a guess, the tap opens the choice of a city, until there is one
        Prefs.sp(c).edit().clear().commit();
        show(Widgets.one(c, "board", WidgetData.at(c, at(28, 15, 40)), 344, 164), 344, 164).findViewById(R.id.wRoot).performClick();
        Uri u = Shadows.shadowOf(RuntimeEnvironment.getApplication()).getNextStartedActivity().getData();
        assertEquals("prayer", u.getFragment());
        assertTrue(LauncherActivity.stamp(c, u).toString().matches(".*[?]twa=1&w=1&s=0&t=\\d+&v=\\d+&u=0&city=1#prayer"));
        config("");
        assertTrue(!LauncherActivity.stamp(c, u).toString().contains("city"));
    }

    @Test
    public void tellsTheSiteOfANewerVersion() {
        org.robolectric.Shadows.shadowOf(c.getPackageManager()).getInternalMutablePackageInfo(c.getPackageName()).versionCode = 9;
        assertTrue(opening().contains("&v=9&u=0"));
        Updates.note(c, 10);
        assertTrue(opening().contains("&v=9&u=10"));
        // installed: what was kept no longer counts
        org.robolectric.Shadows.shadowOf(c.getPackageManager()).getInternalMutablePackageInfo(c.getPackageName()).versionCode = 10;
        assertTrue(opening().contains("&v=10&u=0"));
        Updates.check(c); // no Google Play here: nothing happens
    }
}
