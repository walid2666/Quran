package io.github.walid2666.quran;

import android.content.Context;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.TimeZone;

/** Home-screen widget: next prayer + ayah of the day (same pick as the web app). */
public class QuranWidget extends Widgets.Base {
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
    String design() { return "ayah"; }

    /** dayAyah(n) from the web app: g=(n*7919)%6236, skip ayat shorter than 6 words. n = local days since epoch. */
    static synchronized String[] ayah(Context c, long now) {
        long n = Math.floorDiv(now + TimeZone.getDefault().getOffset(now), 86400000L);
        String key = n + (Prefs.en(c) ? "en" : "ar");
        String[] kept = Prefs.sp(c).getString("ayah", "").split("\n");
        if (kept.length == 3 && kept[0].equals(key)) return new String[]{kept[1], kept[2]};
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
                for (int s = 0; s < SUR.length(); s++) { int len = SUR.getJSONArray(s).getJSONArray(2).length(); for (int a = 0; a < len; a++) fl.add(new int[]{s, a}); }
                FLAT = fl.toArray(new int[0][]);
            }
            int g = (int) (((n * 7919) % 6236 + 6236) % 6236);
            for (int guard = 0; guard < 6236; guard++) {
                if (dayOk(g)) {
                    int s = FLAT[g][0], gg = FLAT[g][1];
                    String[] a = {text(g), Prefs.texts(c).ayahRef(s, SUR.getJSONArray(s).getString(0), gg + 1)};
                    Prefs.sp(c).edit().putString("ayah", key + "\n" + a[0] + "\n" + a[1]).apply();
                    return a;
                }
                g = (g + 1) % 6236;
            }
        } catch (Exception ignored) { }
        return new String[]{"\uFD3Fأَلَا بِذِكْرِ ٱللَّهِ تَطْمَئِنُّ ٱلْقُلُوبُ\uFD3E", Prefs.texts(c).ayahRef(12, "الرعد", 28)};
    }
}
