package io.github.walid2666.quran;

import java.util.Calendar;
import java.util.TimeZone;

/** Port of the web app's prayTimes() so the native alarms match the app exactly. */
public final class PrayerCalc {
    private static final double D2R = Math.PI / 180, R2D = 180 / Math.PI;
    public static final String[] KEYS = {"f", "s", "d", "a", "m", "i"};

    static double julian(int y, int m, int d) {
        if (m <= 2) { y--; m += 12; }
        int A = (int) Math.floor(y / 100.0), B = 2 - A + (int) Math.floor(A / 4.0);
        return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + d + B - 1524.5;
    }

    static double[] sunPos(double jd) {
        double D = jd - 2451545, g = (357.529 + 0.98560028 * D) * D2R, q = 280.459 + 0.98564736 * D;
        double L = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * D2R, e = (23.439 - 0.00000036 * D) * D2R;
        double RA = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)) * R2D / 15, dec = Math.asin(Math.sin(e) * Math.sin(L)) * R2D;
        double eq = q / 15 - (((RA % 24) + 24) % 24); eq = ((eq % 24) + 24) % 24; if (eq > 12) eq -= 24;
        return new double[]{dec, eq};
    }

    /** Returns epoch millis for f,s,d,a,m,i on the given local date. ishaMin>0 means isha = maghrib + minutes. */
    public static long[] times(int y, int mo, int d, double lat, double lng, double fajrA, double ishaA, double ishaMin, double asrF) {
        final double jd0 = julian(y, mo, d) - lng / 360;
        double[] T = {5, 6, 12, 13, 18, 18};
        for (int k = 0; k < 2; k++) {
            double f = ang(jd0, lat, fajrA, T[0], true), s = ang(jd0, lat, 0.833, T[1], true), dh = mid(jd0, T[2]);
            double a = asr(jd0, lat, asrF, T[3]), m = ang(jd0, lat, 0.833, T[4], false), i = ishaMin > 0 ? 0 : ang(jd0, lat, ishaA, T[5], false);
            T = new double[]{f, s, dh, a, m, i};
        }
        if (ishaMin > 0) T[5] = T[4] + ishaMin / 60;
        Calendar c = Calendar.getInstance(TimeZone.getTimeZone("UTC"));
        c.clear(); c.set(y, mo - 1, d, 0, 0, 0);
        long base = c.getTimeInMillis();
        long[] out = new long[6];
        for (int k = 0; k < 6; k++) out[k] = base + (long) ((T[k] - lng / 15) * 3600e3) + (k == 2 ? 60000 : 0);
        return out;
    }

    private static double mid(double jd0, double t) { return 12 - sunPos(jd0 + t / 24)[1]; }

    private static double ang(double jd0, double lat, double a, double t, boolean ccw) {
        double dec = sunPos(jd0 + t / 24)[0];
        double v = (-Math.sin(a * D2R) - Math.sin(dec * D2R) * Math.sin(lat * D2R)) / (Math.cos(dec * D2R) * Math.cos(lat * D2R));
        double T = Math.acos(Math.max(-1, Math.min(1, v))) * R2D / 15;
        return mid(jd0, t) + (ccw ? -T : T);
    }

    private static double asr(double jd0, double lat, double f, double t) {
        double dec = sunPos(jd0 + t / 24)[0];
        double a = -Math.atan(1 / (f + Math.tan(Math.abs(lat - dec) * D2R))) * R2D;
        return ang(jd0, lat, a, t, false);
    }
}
