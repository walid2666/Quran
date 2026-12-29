package io.github.walid2666.quran;

import android.content.Context;
import android.icu.text.TimeZoneNames;
import android.icu.util.ULocale;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.util.Locale;
import java.util.TimeZone;

/**
 * A place for the widgets until the person has chosen one in the app: the city the phone's time zone is named after.
 * It needs no permission and nothing leaves the phone. The widgets show its name, so that a wrong one is noticed.
 */
final class Guess {
    private static String zone;
    private static JSONObject place;

    /** The same form as the settings from the web app: la, lo and the angles usual in that country. */
    static synchronized JSONObject place(Context c) {
        String id = TimeZone.getDefault().getID();
        if (id.equals(zone)) return place;
        String[] at = {"Africa/Cairo", "30.05", "31.25", "EG"}, country = null, own = null;
        try (BufferedReader r = new BufferedReader(new InputStreamReader(c.getAssets().open("w/zones.txt"), "UTF-8"))) {
            String home = Locale.getDefault().getCountry();
            for (String l; own == null && (l = r.readLine()) != null; ) {
                String[] p = l.split(" ");
                if (p[0].equals(id)) own = p;
                else if (country == null && p[3].equals(home)) country = p; // a zone without a city, such as GMT+3
            }
        } catch (java.io.IOException ignored) { }
        if (own != null) at = own; else if (country != null) at = country;
        double fa = 18, ia = 17, im = 0;
        switch (at[3]) {
            case "EG": fa = 19.5; ia = 17.5; break;
            case "SA": fa = 18.5; ia = 0; im = 90; break;
            case "AE": case "KW": case "QA": case "BH": case "OM": fa = 18.2; ia = 18.2; break;
            case "PK": case "IN": case "BD": case "AF": ia = 18; break;
            case "US": case "CA": fa = 15; ia = 15; break;
            default:
        }
        try {
            JSONObject o = new JSONObject().put("la", Double.parseDouble(at[1])).put("lo", Double.parseDouble(at[2])).put("fa", fa).put("ia", ia).put("im", im).put("as", 1).put("tz", at[0]);
            zone = id;
            place = o;
            return o;
        } catch (org.json.JSONException e) { return new JSONObject(); }
    }

    static String name(Context c, boolean en) {
        String id = place(c).optString("tz"), n = null;
        try {
            String known = android.icu.util.TimeZone.getCanonicalID(id);
            n = TimeZoneNames.getInstance(new ULocale(en ? "en" : "ar")).getExemplarLocationName(known == null ? id : known);
        } catch (RuntimeException ignored) { }
        return n == null || n.isEmpty() ? id.substring(id.lastIndexOf('/') + 1).replace('_', ' ') : n;
    }
}
