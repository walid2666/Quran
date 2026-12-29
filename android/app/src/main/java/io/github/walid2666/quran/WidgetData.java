package io.github.walid2666.quran;

import android.content.Context;
import android.icu.util.IslamicCalendar;

import java.util.Calendar;
import java.util.Date;
import java.util.TimeZone;

/** What a widget has to say at one moment: the day's prayers, the next one, the Hijri date and the ayah of the day. */
final class WidgetData {
    Texts t;
    /** The city's name while it is only a guess from the time zone, otherwise null. */
    String guess;
    long now;
    /** Today's six times; tomorrow's once Isha has passed. */
    long[] times;
    /** Prayer index and moment of the next one, and the moment of the one before it. */
    int next;
    long nextAt, prevAt;
    /** Sunrise, sunset and the sunrise or sunset around now, for the sky. */
    boolean day;
    float skyPart;
    /** 0 night, 1 dawn, 2 morning, 3 afternoon, 4 before sunset, 5 dusk. */
    int phase;
    boolean south;
    int hd, hm, hy;
    private Context c;
    private String[] ayah;

    static WidgetData now(Context c, boolean en) { return at(c, System.currentTimeMillis(), en); }

    static WidgetData at(Context c, long now) { return at(c, now, Prefs.en(c)); }

    static WidgetData at(Context c, long now, boolean en) {
        WidgetData d = base(c, now, en);
        if (!Prefs.ready(c)) d.guess = Guess.name(c, en);
        d.south = Prefs.place(c).optDouble("la") < 0;
        d.fill(Prefs.times(c, now, -1), Prefs.times(c, now, 0), Prefs.times(c, now, 1));
        return d;
    }

    /** Cairo on an ordinary afternoon, for the pictures in the phone's widget list. */
    static WidgetData sample(Context c, boolean en) {
        TimeZone z = TimeZone.getDefault();
        Calendar q = Calendar.getInstance(TimeZone.getTimeZone("UTC"));
        q.clear();
        q.set(2026, 11, 28, 0, 0, 0);
        long base = q.getTimeInMillis() - z.getOffset(q.getTimeInMillis());
        int[] m = {317, 409, 717, 884, 1023, 1106};
        long[][] x = new long[3][6];
        for (int k = 0; k < 6; k++) for (int d = 0; d < 3; d++) x[d][k] = base + (d - 1) * 86400000L + m[k] * 60000L;
        WidgetData d = base(c, base + (15 * 60 + 39) * 60000L + 37000, en);
        d.fill(x[0], x[1], x[2]);
        return d;
    }

    private static WidgetData base(Context c, long now, boolean en) {
        WidgetData d = new WidgetData();
        d.t = new Texts(en);
        d.now = now;
        int[] h = hijri(now);
        d.hd = h[0]; d.hm = h[1]; d.hy = h[2];
        d.c = c;
        return d;
    }

    /** Day, month (from 0) and year. */
    static int[] hijri(long at) {
        IslamicCalendar h = new IslamicCalendar();
        h.setCalculationType(IslamicCalendar.CalculationType.ISLAMIC_UMALQURA);
        h.setTime(new Date(at));
        return new int[]{h.get(IslamicCalendar.DAY_OF_MONTH), h.get(IslamicCalendar.MONTH), h.get(IslamicCalendar.YEAR)};
    }

    private void fill(long[] y, long[] t0, long[] t1) {
        next = -1;
        long prev = y[5];
        for (int k = 0; k < 6 && next < 0; k++) {
            if (k == 1) continue;
            if (t0[k] > now) { next = k; nextAt = t0[k]; } else prev = t0[k];
        }
        times = t0;
        if (next < 0) { next = 0; nextAt = t1[0]; times = t1; }
        prevAt = prev;
        day = now >= t0[1] && now < t0[4];
        if (day) skyPart = part(t0[1], t0[4]);
        else skyPart = now < t0[1] ? part(y[4], t0[1]) : part(t0[4], t1[1]);
        phase = now < t0[0] || now >= t0[5] ? 0 : now < t0[1] ? 1 : now < t0[2] ? 2 : now < t0[3] ? 3 : now < t0[4] ? 4 : 5;
    }

    private float part(long a, long b) { return b <= a ? 0 : Math.max(0, Math.min(1, (now - a) / (float) (b - a))); }

    float progress() { return part(prevAt, nextAt); }

    /** Text and place of the ayah of the day, read only by the widgets that show it. */
    String[] ayah() {
        if (ayah == null) ayah = QuranWidget.ayah(c, now, t);
        return ayah;
    }

    /** Days since the new moon. */
    double moonAge() {
        double d = (now / 86400000.0 - 10962.7597) % 29.530588853;
        return d < 0 ? d + 29.530588853 : d;
    }

    /** "1:23:23", as the phone writes it. */
    String countdown() {
        long s = Math.max(0, (nextAt - now) / 1000);
        return Texts.phoneDigits(s >= 3600 ? String.format(java.util.Locale.ENGLISH, "%d:%02d:%02d", s / 3600, s / 60 % 60, s % 60) : String.format(java.util.Locale.ENGLISH, "%02d:%02d", s / 60, s % 60));
    }

    /** For people who have the screen read to them. */
    String spoken(String design) {
        StringBuilder b = new StringBuilder(t.weekday(now) + t.comma() + t.hijriDay(hd, hm) + " " + t.era(hy));
        if (design.equals("moon") || design.equals("leaf")) return b.toString();
        if (guess != null) b.append(". ").append(guess).append(". ").append(t.chooseCity());
        for (int k = 0; k < 6; k++) b.append(". ").append(t.prayer(k)).append(" ").append(t.clock(times[k], true));
        if (design.equals("ayah") || design.equals("all")) b.append(". ").append(ayah()[0]).append(". ").append(ayah()[1]);
        return b.toString();
    }
}
