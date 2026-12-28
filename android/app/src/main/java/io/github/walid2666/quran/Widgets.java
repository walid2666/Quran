package io.github.walid2666.quran;

import android.app.Activity;
import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.appwidget.AppWidgetProviderInfo;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;

import java.util.Calendar;

/**
 * The home-screen widgets. Each one is a picture drawn by {@link WidgetArt}, with a live countdown on top that the
 * phone itself runs, so the app does not have to wake up every second.
 */
public final class Widgets {
    private static final String ALARM = "io.github.walid2666.quran.WIDGET", TICK = "io.github.walid2666.quran.TICK";
    private static final long EVERY = 10 * 60000L;

    /** One widget in the phone's list. The class name is what the phone remembers, so never rename one. */
    public abstract static class Base extends AppWidgetProvider {
        abstract String design();

        @Override
        public void onUpdate(Context c, AppWidgetManager m, int[] ids) { show(c, m, design(), ids); plan(c); }

        @Override
        public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle o) { show(c, m, design(), new int[]{id}); }
    }

    public static class Kiswa extends Base { String design() { return "kiswa"; } }
    public static class Sky extends Base { String design() { return "sky"; } }
    public static class Lantern extends Base { String design() { return "lantern"; } }
    public static class Glass extends Base { String design() { return "glass"; } }
    public static class Ring extends Base { String design() { return "ring"; } }
    public static class Moon extends Base { String design() { return "moon"; } }
    public static class Leaf extends Base { String design() { return "leaf"; } }
    public static class Mini extends Base { String design() { return "mini"; } }
    public static class Bar extends Base { String design() { return "bar"; } }
    public static class Mihrab extends Base { String design() { return "mihrab"; } }
    public static class All extends Base { String design() { return "all"; } }

    static final Base[] LIST = {new Kiswa(), new Sky(), new Lantern(), new Glass(), new QuranWidget(), new Ring(), new Moon(), new Leaf(), new Mini(), new Bar(), new Mihrab(), new All()};

    static int[] ids(Context c, Base b) { return AppWidgetManager.getInstance(c).getAppWidgetIds(new ComponentName(c, b.getClass())); }

    /** Redraws every widget on the home screen. Off the main thread while the app is opening, so opening stays quick. */
    public static void refresh(Context c) {
        final Context app = c.getApplicationContext();
        if (c instanceof Activity) new Thread(() -> all(app)).start();
        else all(app);
    }

    private static void all(Context c) {
        try {
            AppWidgetManager m = AppWidgetManager.getInstance(c);
            for (Base b : LIST) show(c, m, b.design(), ids(c, b));
            plan(c);
            previews(c, m);
        } catch (RuntimeException ignored) { }
    }

    private static void show(Context c, AppWidgetManager m, String design, int[] ids) {
        if (ids.length == 0) return;
        WidgetData d = WidgetData.now(c);
        for (int id : ids) m.updateAppWidget(id, views(c, design, d, m.getAppWidgetOptions(id)));
    }

    /** Next redraw: at the next prayer or at midnight, and about every ten minutes in between while the phone is awake. */
    private static void plan(Context c) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        PendingIntent at = AdhanScheduler.pi(c, ALARM, 0), tick = AdhanScheduler.pi(c, TICK, 0);
        am.cancel(at);
        am.cancel(tick);
        boolean any = false;
        for (Base b : LIST) any |= ids(c, b).length > 0;
        if (!any) return;
        Calendar mid = Calendar.getInstance();
        mid.add(Calendar.DAY_OF_YEAR, 1);
        mid.set(Calendar.HOUR_OF_DAY, 0); mid.set(Calendar.MINUTE, 0); mid.set(Calendar.SECOND, 0); mid.set(Calendar.MILLISECOND, 0);
        long next = mid.getTimeInMillis();
        if (Prefs.ready(c)) next = Math.min(next, Prefs.next(c)[1]);
        // RTC, not RTC_WAKEUP: nobody looks at a widget while the phone sleeps
        if (Health.exactOk(c)) try { am.setExact(AlarmManager.RTC, next + 500, at); } catch (SecurityException e) { am.set(AlarmManager.RTC, next + 500, at); }
        else am.set(AlarmManager.RTC, next + 500, at);
        am.set(AlarmManager.RTC, System.currentTimeMillis() + EVERY, tick);
    }

    /** Two pictures, for the phone held upright and sideways. */
    static RemoteViews views(Context c, String design, WidgetData d, Bundle o) {
        int[] n = WidgetArt.size(design);
        int w1 = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0), h1 = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0);
        int w2 = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, 0), h2 = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 0);
        if (w1 < 40 || h1 < 40) { w1 = n[0]; h1 = n[1]; }
        RemoteViews up = one(c, design, d, w1, h1);
        if (w2 < 40 || h2 < 40 || (w2 == w1 && h2 == h1)) return up;
        return new RemoteViews(one(c, design, d, w2, h2), up);
    }

    static RemoteViews one(Context c, String design, WidgetData d, int w, int h) {
        // the phone refuses widgets whose pictures are much bigger than the screen
        float px = Math.min(c.getResources().getDisplayMetrics().density, (float) Math.sqrt(900000.0 / (w * h)));
        WidgetArt art = new WidgetArt(c, d, false);
        Bitmap b = art.draw(design, w, h, px);
        WidgetArt.Count k = art.count;
        int layout = k == null || k.align == 0 ? R.layout.widget_center : k.align < 0 ? R.layout.widget_left : R.layout.widget_right;
        RemoteViews v = new RemoteViews(c.getPackageName(), layout);
        v.setImageViewBitmap(R.id.wPic, b);
        v.setContentDescription(R.id.wPic, d.spoken(design));
        if (k == null) {
            v.setViewVisibility(R.id.wCount, View.GONE);
        } else {
            float den = c.getResources().getDisplayMetrics().density;
            // the clock is centred on k.y: the box around it reaches equally far above and below
            float half = k.size;
            int top = Math.round((k.y - half) * den), bottom = Math.round((h - k.y - half) * den);
            int left = 0, right = 0;
            if (k.align < 0) left = Math.round(k.x * den);
            else if (k.align > 0) right = Math.round((w - k.x) * den);
            else if (k.x < w / 2f) right = Math.round((w - 2 * k.x) * den);
            else left = Math.round((2 * k.x - w) * den);
            v.setViewPadding(R.id.wBox, left, Math.max(0, top), right, Math.max(0, bottom));
            v.setTextViewTextSize(R.id.wCount, TypedValue.COMPLEX_UNIT_DIP, k.size);
            v.setTextColor(R.id.wCount, k.color);
            v.setChronometerCountDown(R.id.wCount, true);
            v.setChronometer(R.id.wCount, SystemClock.elapsedRealtime() + d.nextAt - System.currentTimeMillis(), null, true);
        }
        String page = !d.ready && design.equals("ayah") ? "prayer" : design.equals("moon") || design.equals("leaf") ? "hijri" : design.equals("ayah") ? "tadabbur" : "prayer";
        Uri u = Uri.parse(c.getString(R.string.launchUrl) + "#" + page);
        Intent open = new Intent(c, LauncherActivity.class).setAction(Intent.ACTION_VIEW).setData(u);
        v.setOnClickPendingIntent(R.id.wRoot, PendingIntent.getActivity(c, 3, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        return v;
    }

    /** Android 15 and later can show a drawn sample in the widget list, so there it follows the app's language, not the phone's. */
    private static void previews(Context c, AppWidgetManager m) {
        if (Build.VERSION.SDK_INT < 35) return;
        try {
            String key = BuildInfo.code(c) + (Prefs.en(c) ? "en" : "ar");
            int done = key.equals(Prefs.sp(c).getString("pvKey", "")) ? Prefs.sp(c).getInt("pvN", 0) : 0;
            WidgetData d = done < LIST.length ? WidgetData.sample(c) : null;
            for (; done < LIST.length; done++) {
                String g = LIST[done].design();
                int[] n = WidgetArt.size(g);
                RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_center);
                v.setImageViewBitmap(R.id.wPic, new WidgetArt(c, d, true).draw(g, n[0], n[1], 2));
                v.setViewVisibility(R.id.wCount, View.GONE);
                // false: Android allows only a few of these an hour, the rest wait for the next refresh
                if (!m.setWidgetPreview(new ComponentName(c, LIST[done].getClass()), AppWidgetProviderInfo.WIDGET_CATEGORY_HOME_SCREEN, v)) break;
            }
            Prefs.sp(c).edit().putString("pvKey", key).putInt("pvN", done).apply();
        } catch (RuntimeException ignored) { }
    }

    private static final class BuildInfo {
        static long code(Context c) {
            try { return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).getLongVersionCode(); } catch (Exception e) { return 0; }
        }
    }
}
