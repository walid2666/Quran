package io.github.walid2666.quran;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONObject;

import java.util.Calendar;
import java.util.Locale;

/** Settings synced from the web app (prayer location, method, adhan choices). */
public final class Prefs {
    static SharedPreferences sp(Context c) { return c.getSharedPreferences("adhan", Context.MODE_PRIVATE); }

    public static JSONObject cfg(Context c) {
        try { return new JSONObject(sp(c).getString("cfg", "{}")); } catch (Exception e) { return new JSONObject(); }
    }

    public static boolean ready(Context c) { return cfg(c).has("la"); }

    /** What the widgets count from: the person's own place, or a guess until there is one. */
    static JSONObject place(Context c) { return ready(c) ? cfg(c) : Guess.place(c); }

    /** The person switched the adhan on. "wo" (widgets only): the app sent the place by itself, only for the widgets. */
    public static boolean adhan(Context c) { return ready(c) && cfg(c).optInt("wo", 0) != 1; }

    /** Saves settings from the web app. Sent by itself ("q"), they never switch the adhan on. Returns whether it was sent by itself. */
    static boolean save(Context c, JSONObject o) throws org.json.JSONException {
        boolean quiet = o.optInt("q", 0) == 1;
        o.remove("q");
        o.remove("wo");
        if (quiet && !adhan(c)) o.put("wo", 1);
        sp(c).edit().putString("cfg", o.toString()).apply();
        return quiet;
    }

    /** The app's language, sent with the settings ("en":1). Until the first sync, the phone's language. */
    public static boolean en(Context c) {
        return ready(c) ? cfg(c).optInt("en", 0) == 1 : !"ar".equals(Locale.getDefault().getLanguage());
    }

    public static Texts texts(Context c) { return new Texts(en(c)); }

    /** Times (with the user's minute offsets) for the local day at offset dayOff from today. */
    public static long[] times(Context c, int dayOff) { return times(c, System.currentTimeMillis(), dayOff); }

    /** The same, counted from the local day of the moment now. */
    static long[] times(Context c, long now, int dayOff) {
        JSONObject o = place(c);
        Calendar cal = Calendar.getInstance();
        cal.setTimeInMillis(now);
        cal.add(Calendar.DAY_OF_YEAR, dayOff);
        long[] t = PrayerCalc.times(cal.get(Calendar.YEAR), cal.get(Calendar.MONTH) + 1, cal.get(Calendar.DAY_OF_MONTH),
                o.optDouble("la"), o.optDouble("lo"), o.optDouble("fa", 19.5), o.optDouble("ia", 17.5), o.optDouble("im", 0), o.optDouble("as", 1));
        JSONObject adj = o.optJSONObject("adj");
        if (adj != null) for (int k = 0; k < 6; k++) t[k] += adj.optInt(PrayerCalc.KEYS[k], 0) * 60000L;
        return t;
    }

    public static boolean on(Context c, int k) {
        JSONObject on = cfg(c).optJSONObject("on");
        return k != 1 && (on == null || on.optInt(PrayerCalc.KEYS[k], 1) == 1);
    }

    /** Next prayer index (0,2,3,4,5) and its time, skipping sunrise. */
    public static long[] next(Context c) {
        long now = System.currentTimeMillis();
        for (int d = 0; d < 2; d++) {
            long[] t = times(c, d);
            for (int k = 0; k < 6; k++) if (k != 1 && t[k] > now) return new long[]{k, t[k]};
        }
        return new long[]{0, times(c, 1)[0]};
    }
}
