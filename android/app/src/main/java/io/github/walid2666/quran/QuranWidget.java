package io.github.walid2666.quran;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;

/** Home-screen widget: next prayer + ayah of the day (same pick as the web app). */
public class QuranWidget extends AppWidgetProvider {
    private static JSONArray SUR;
    private static int[][] FLAT;
    private static final java.util.regex.Pattern MARKS = java.util.regex.Pattern.compile("[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u08F0-\u08F3]");
    private static final java.util.regex.Pattern SPEECH = java.util.regex.Pattern.compile("(^| )[وف]?(قال|قالوا|قالت|قالتا|يقول|يقولون|يقولوا|تقول|تقولون|نقول|قيل|نادى)( |$)");

    static String text(int g) throws Exception { return SUR.getJSONArray(FLAT[g][0]).getJSONArray(2).getString(FLAT[g][1]); }

    /** Same rule as the web app's dayOk(): skip short ayat and passages that report others' speech or speak of disbelievers. */
    static boolean dayOk(int g) throws Exception {
        if (text(g).split(" ").length < 6) return false;
        for (int k = 0; k < 3; k++) {
            int x = g - k;
            if (x < 0 || FLAT[x][0] != FLAT[g][0]) break;
            String p = MARKS.matcher(text(x)).replaceAll("");
            if (SPEECH.matcher(p).find() || p.contains("كفروا")) return false;
        }
        return true;
    }

    @Override
    public void onUpdate(Context c, AppWidgetManager m, int[] ids) { for (int id : ids) m.updateAppWidget(id, views(c)); }

    public static void updateAll(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        int[] ids = m.getAppWidgetIds(new ComponentName(c, QuranWidget.class));
        if (ids.length == 0) return;
        RemoteViews v = views(c);
        for (int id : ids) m.updateAppWidget(id, v);
    }

    static String digits(String s) {
        StringBuilder b = new StringBuilder();
        for (char ch : s.toCharArray()) b.append(ch >= '0' && ch <= '9' ? (char) ('٠' + (ch - '0')) : ch);
        return b.toString();
    }

    static RemoteViews views(Context c) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_quran);
        if (Prefs.ready(c)) {
            long[] n = Prefs.next(c);
            SimpleDateFormat f = new SimpleDateFormat("h:mm a", new Locale("ar"));
            v.setTextViewText(R.id.wPrayer, "الصلاة القادمة: " + Prefs.NAMES[(int) n[0]]);
            v.setTextViewText(R.id.wTime, digits(f.format(new Date(n[1]))));
        } else {
            v.setTextViewText(R.id.wPrayer, "افتح «الصلاة» في التطبيق");
            v.setTextViewText(R.id.wTime, "واضغط «فعّل الأذان»");
        }
        String[] a = ayah(c);
        v.setTextViewText(R.id.wAyah, a[0]);
        v.setTextViewText(R.id.wRef, a[1]);
        Intent open = new Intent(c, LauncherActivity.class);
        v.setOnClickPendingIntent(R.id.wRoot, PendingIntent.getActivity(c, 3, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        return v;
    }

    /** dayAyah(n) from the web app: g=(n*7919)%6236, skip ayat shorter than 6 words. n = local days since epoch. */
    static String[] ayah(Context c) {
        try {
            if (SUR == null) {
                InputStream in = c.getAssets().open("quran.json");
                ByteArrayOutputStream bo = new ByteArrayOutputStream(); byte[] buf = new byte[65536]; int r;
                while ((r = in.read(buf)) > 0) bo.write(buf, 0, r);
                in.close();
                SUR = new JSONObject(bo.toString("UTF-8")).getJSONArray("s");
            }
            if (FLAT == null) {
                java.util.ArrayList<int[]> fl = new java.util.ArrayList<>();
                for (int s = 0; s < SUR.length(); s++) { int n = SUR.getJSONArray(s).getJSONArray(2).length(); for (int a = 0; a < n; a++) fl.add(new int[]{s, a}); }
                FLAT = fl.toArray(new int[0][]);
            }
            long now = System.currentTimeMillis();
            long n = Math.floorDiv(now + TimeZone.getDefault().getOffset(now), 86400000L);
            int g = (int) (((n * 7919) % 6236 + 6236) % 6236);
            for (int guard = 0; guard < 6236; guard++) {
                if (dayOk(g)) {
                    int s = FLAT[g][0], gg = FLAT[g][1];
                    return new String[]{"\uFD3F" + text(g) + "\uFD3E", digits("سورة " + SUR.getJSONArray(s).getString(0) + " · " + (gg + 1))};
                }
                g = (g + 1) % 6236;
            }
        } catch (Exception ignored) { }
        return new String[]{"﴿أَلَا بِذِكْرِ ٱللَّهِ تَطْمَئِنُّ ٱلْقُلُوبُ﴾", "سورة الرعد · ٢٨"};
    }
}
