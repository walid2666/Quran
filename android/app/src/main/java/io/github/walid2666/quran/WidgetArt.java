package io.github.walid2666.quran;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.DashPathEffect;
import android.graphics.LinearGradient;
import android.graphics.Matrix;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.text.Layout;
import android.text.SpannableString;
import android.text.StaticLayout;
import android.text.TextPaint;
import android.text.style.ForegroundColorSpan;

import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Draws the widgets. Measures are in units of the design (see {@link #size}); the picture is as large as the widget on
 * the phone, so a design that is made wider or taller spreads out. "From the start" means from the right in Arabic and
 * from the left in English.
 */
final class WidgetArt {
    /** Where the running countdown goes, in dp from the left and top of the widget. align: -1 left, 0 centre, 1 right. */
    static final class Count { float x, y, size; int align, color; }

    private static final int START = 1, CENTER = 0, END = -1;
    private static final int[] GOLD = {0xFFFBE9B0, 0xFFD8AE55, 0xFFA87A2A};
    private static final Map<String, Typeface> FONTS = new HashMap<>();
    private static final Pattern MARKS = Pattern.compile("[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]");
    /** Every form of the divine name, once the vowel marks are off. */
    private static final Pattern NAME = Pattern.compile("[\u0621\u0623\u0648\u0641\u0628\u062A\u0643]*[\u0671\u0627]?\u0644\u0644\u0647|[\u0671\u0627]\u0644\u0644\u0647\u0645");

    private final Context c;
    private final WidgetData d;
    private final Texts t;
    private final boolean en, sample;
    private Canvas g;
    /** Size of the widget in design units, and dp per unit. */
    private float w, h, u;
    Count count;

    /** sample: a still picture, with the countdown drawn in it. */
    WidgetArt(Context c, WidgetData d, boolean sample) { this.c = c; this.d = d; this.t = d.t; this.en = t.isEnglish(); this.sample = sample; }

    static int[] size(String design) {
        switch (design) {
            case "ring": case "moon": case "leaf": case "mini": return new int[]{164, 164};
            case "bar": return new int[]{344, 76};
            case "mihrab": case "all": return new int[]{344, 344};
            default: return new int[]{344, 164};
        }
    }

    Bitmap draw(String design, float wDp, float hDp, float px) {
        int[] n = size(design);
        u = Math.min(wDp / n[0], hDp / n[1]);
        w = wDp / u;
        h = hDp / u;
        Bitmap b = Bitmap.createBitmap(Math.max(1, Math.round(wDp * px)), Math.max(1, Math.round(hDp * px)), Bitmap.Config.ARGB_8888);
        g = new Canvas(b);
        g.scale(b.getWidth() / w, b.getHeight() / h);
        boolean dates = design.equals("moon") || design.equals("leaf") || design.equals("ayah");
        if (!d.ready && !dates) { setup(); round(26); return b; }
        switch (design) {
            case "kiswa": kiswa(); break;
            case "sky": sky(); break;
            case "lantern": lantern(); break;
            case "glass": glass(); break;
            case "ring": ring(); break;
            case "moon": moonToday(); break;
            case "leaf": leaf(); break;
            case "mini": mini(); break;
            case "bar": bar(); break;
            case "mihrab": mihrab(); break;
            case "all": all(); break;
            default: ayah();
        }
        round(design.equals("bar") ? Math.min(38, h / 2) : 26);
        return b;
    }

    /** Smooth rounded corners: everything outside them is wiped. */
    private void round(float r) {
        Path p = new Path();
        p.addRect(-1, -1, w + 1, h + 1, Path.Direction.CW);
        p.addRoundRect(new RectF(0, 0, w, h), r, r, Path.Direction.CCW);
        p.setFillType(Path.FillType.WINDING);
        Paint q = new Paint(Paint.ANTI_ALIAS_FLAG);
        q.setXfermode(new android.graphics.PorterDuffXfermode(android.graphics.PorterDuff.Mode.CLEAR));
        g.drawPath(p, q);
    }

    /* ---------- the twelve designs ---------- */

    private void kiswa() {
        fill(linear(0, 0, w * .35f, h, 0xFF1C1A17, 0xFF0B0A09));
        stars8(0xFFD8AE55, .13f, 26);
        float line = h * .378f;
        Paint gold = shade(linear(0, 0, w, 0, GOLD));
        g.drawRect(0, line, w, line + 1.2f, gold);
        gold.setAlpha(180);
        g.drawRect(0, line + 4, w, line + 4.6f, gold);
        float y = (line - 62) / 2;
        text(t.leftUntil(d.next), 16, y + 25, 13.5f, "elm", 0xD0F5E6BD, START, w * .5f);
        clock(16, y + 43, 25, Color.WHITE, START);
        text(t.hijriDay(d.hd, d.hm), w - 16, y + 31, 19, "aref", 0xFFE9C878, END, w * .42f);
        text(t.weekday(d.now) + t.comma() + t.era(d.hy), w - 16, y + 50, 12, "elm", 0xD0F5E6BD, END, w * .42f);
        float cw = (w - 16 + 3) / 6 - 3, top = line + 12, bottom = h - 10;
        for (int k = 0; k < 6; k++) {
            float x = 8 + k * (cw + 3);
            boolean on = k == d.next;
            if (on) g.drawPath(arch(left(x, cw), top, cw, bottom - top, .36f * 80 / (bottom - top)), shade(linear(0, top, 0, bottom, GOLD)));
            float m = top + (bottom - top) * .5f;
            text(t.prayer(k), x + cw / 2, m - 1, 14, "elm", on ? 0xFF1B1206 : 0xFFF5E6BD, CENTER, cw - 4);
            text(t.clock(d.times[k], false), x + cw / 2, m + 21, 16, "almb", on ? 0xFF1B1206 : Color.WHITE, CENTER, cw - 3);
        }
    }

    private static final int[][] SKY = {
            {0xFF0F0B22, 0xFF231A44, 0xFF43305F, 0xFF6B4A6C}, {0xFF2A2350, 0xFF6A4778, 0xFFD48A7C, 0xFFF8D3A0}, {0xFF1F6F78, 0xFF4B9C98, 0xFFA5CDB0, 0xFFF6E6B4},
            {0xFF22666E, 0xFF5C9C8C, 0xFFCDBE86, 0xFFF7DE9E}, {0xFF3A2A5C, 0xFFA4476A, 0xFFEE8A5A, 0xFFFBD08A}, {0xFF1E1640, 0xFF5A2F66, 0xFFB4526A, 0xFFEE9A6A}};
    private static final int[] GROUND = {0xFF0A0718, 0xFF1F1533, 0xFF0D3B40, 0xFF123C3E, 0xFF2C1631, 0xFF190F2B};

    private void sky() {
        float land = h - 28, top = 70;
        LinearGradient sh = new LinearGradient(0, 0, 0, h, SKY[d.phase], new float[]{0, .38f, .68f, 1}, Shader.TileMode.CLAMP);
        fill(sh);
        if (d.phase == 0 || d.phase == 1 || d.phase == 5) dots(w, land - 20, d.phase == 0 ? 70 : 24, 7, 76);
        float x0 = 30, x1 = w - 30, base = land - 8;
        Path arc = new Path();
        for (int i = 0; i <= 40; i++) {
            float q = i / 40f, x = at(x0 + (x1 - x0) * q), y = base - (float) Math.sin(Math.PI * q) * (base - top);
            if (i == 0) arc.moveTo(x, y); else arc.lineTo(x, y);
        }
        Paint p = stroke(0x80FFFFFF, 1.4f);
        p.setStrokeCap(Paint.Cap.ROUND);
        p.setPathEffect(new DashPathEffect(new float[]{2, 5}, 0));
        g.drawPath(arc, p);
        float sx = at(x0 + (x1 - x0) * d.skyPart), sy = base - (float) Math.sin(Math.PI * d.skyPart) * (base - top);
        if (d.day) {
            circle(sx, sy, 30, 0x29FFE7A8); circle(sx, sy, 20, 0x47FFE7A8); circle(sx, sy, 11, 0xFFFFF6D6);
        } else moon(sx, sy, 10);
        Path hill = new Path();
        hill.moveTo(0, land - 12); hill.quadTo(w * .17f, land - 28, w * .35f, land - 16); hill.quadTo(w * .52f, land - 6, w * .7f, land - 20); hill.quadTo(w * .87f, land - 28, w, land - 14);
        hill.lineTo(w, h); hill.lineTo(0, h); hill.close();
        g.drawPath(hill, paint((GROUND[d.phase] & 0xFFFFFF) | 0x80000000));
        mosque(w / 2, land + 2, .78f * Math.min(1.5f, h / 164), GROUND[d.phase]);
        g.drawRect(0, land, w, h, paint(GROUND[d.phase]));
        text(t.nextLabel(), 16, 24, 12, "alex", 0xF0FFFFFF, START, w * .45f);
        text(t.prayer(d.next), 16, 49, 25, "alexb", Color.WHITE, START, w * .45f);
        text(t.clock(d.nextAt, true), 16, 69, 15, "almb", Color.WHITE, START, w * .4f);
        text(t.left(), w - 16, 24, 12, "alex", 0xF0FFFFFF, END, w * .4f);
        clock(w - 16, 42, 25, Color.WHITE, END);
        text(t.weekday(d.now) + " " + t.hijriDay(d.hd, d.hm) + " " + t.era(d.hy), w / 2, h - 9, 13, "alex", 0xFFFFE2B0, CENTER, w - 40);
    }

    private void lantern() {
        fill(linear(0, 0, 0, h, 0xFF07282B, 0xFF0D4546));
        stars8(0xFFC9974A, .12f, 30);
        int[] five = {0, 2, 3, 4, 5};
        float step = (w - 9) / 5, s = Math.min(1.35f, (h - 45) / 119), extra = Math.max(0, h - 45 - 119 * s) / 2;
        for (int i = 0; i < 5; i++) {
            int k = five[i];
            boolean on = k == d.next;
            float cx = at(4.5f + step * (i + .5f)), top = extra + (on ? 24 : 14) * s;
            int metal = on ? 0xFFFFD46B : 0xFFC9974A;
            g.drawRect(cx - .6f, 0, cx + .6f, top + s, paint(0xFFC9974A));
            if (on) {
                Paint glow = new Paint(Paint.ANTI_ALIAS_FLAG);
                float r = 46 * s, gy = top + 42 * s;
                glow.setShader(new RadialGradient(cx, gy, r, 0xB0FFD46B, 0x00FFD46B, Shader.TileMode.CLAMP));
                g.drawCircle(cx, gy, r, glow);
            }
            g.save();
            g.translate(cx - 25 * s, top);
            g.scale(s, s);
            g.drawPath(svg("M17 9Q18 2 25 0Q32 2 33 9Z"), paint(metal));
            g.drawRoundRect(new RectF(13, 9, 37, 12.5f), 1.5f, 1.5f, paint(metal));
            Path body = svg("M14 12.5H36Q50 26 49 47Q48 66 37 74H13Q2 66 1 47Q0 26 14 12.5Z");
            g.drawPath(body, shade(on ? linear(0, 12, 0, 74, 0xFFFFF3C0, 0xFFFFC14D, 0xFFE8902A) : linear(0, 12, 0, 74, 0xFF1C5A5C, 0xFF0C3436)));
            g.drawPath(body, stroke(metal, 1.5f));
            g.drawRoundRect(new RectF(11, 74, 39, 78), 2, 2, paint(metal));
            g.drawPath(svg("M25 78V85M21 78V83M29 78V83"), stroke(metal, 1.3f));
            g.restore();
            float x = 4.5f + step * (i + .5f), m = top + 41 * s;
            text(t.prayer(k), x, m, 13.5f * s, "baloo", on ? 0xFF4A2300 : Color.WHITE, CENTER, 45 * s);
            text(t.clock(d.times[k], false), x, m + 19 * s, 15 * s, "almb", on ? 0xFF4A2300 : Color.WHITE, CENTER, 45 * s);
        }
        float said = text(t.prayerIn(d.next), 18, h - 15, 14.5f, "baloo", Color.WHITE, START, w * .3f);
        clock(18 + said + 5, h - 20, 18, 0xFFFFD98A, START);
        text(t.hijriDay(d.hd, d.hm) + " " + t.hijriYear(d.hy), w - 18, h - 15, 14.5f, "baloo", 0xFFFFE6B0, END, w * .42f);
    }

    private void glass() {
        g.drawRoundRect(new RectF(0, 0, w, h), 26, 26, paint(0x780C0E12));
        g.drawRoundRect(new RectF(.6f, .6f, w - .6f, h - .6f), 25.5f, 25.5f, stroke(0x48FFFFFF, 1.2f));
        text(t.prayer(d.next), 18, 38, 26, "alexb", Color.WHITE, START, w * .45f);
        text(t.weekday(d.now) + " " + t.hijriDay(d.hd, d.hm) + " " + t.hijriYear(d.hy), 18, 59, 12.5f, "alex", 0xE8FFFFFF, START, w * .52f);
        clock(w - 18, 31, 31, Color.WHITE, END);
        text(t.leftToAdhan(), w - 18, 60, 12, "alex", 0xD9FFFFFF, END, w * .36f);
        float line = h * .49f;
        progress(18, line, w - 36, 4, 0x40FFFFFF, paint(0xFFFFD98A));
        float cw = (w - 20) / 6, mid = line + 4 + (h - line - 4) / 2;
        for (int k = 0; k < 6; k++) {
            float x = 10 + k * cw;
            boolean on = k == d.next;
            if (on) g.drawRoundRect(new RectF(left(x + 1, cw - 2), mid - 25, left(x + 1, cw - 2) + cw - 2, mid + 25), 14, 14, paint(0xF2FFD98A));
            text(t.prayer(k), x + cw / 2, mid - 4, 12.5f, on ? "alexb" : "alex", on ? 0xFF241A08 : Color.WHITE, CENTER, cw - 6);
            text(t.clock(d.times[k], false), x + cw / 2, mid + 16, 15.5f, "almb", on ? 0xFF241A08 : Color.WHITE, CENTER, cw - 6);
        }
    }

    private void ayah() {
        fill(0xFF14604A);
        stars8(0xFFF0D489, .55f, 20);
        RectF card = new RectF(11, 11, w - 11, h - 11), in = new RectF(16, 16, w - 16, h - 16);
        g.drawRoundRect(card, 16, 16, paint(0xFFFCF6E4));
        Paint gold = shade(linear(0, 0, w, 0, GOLD));
        gold.setStyle(Paint.Style.STROKE);
        gold.setStrokeWidth(2.4f);
        g.drawRoundRect(card, 16, 16, gold);
        g.drawRoundRect(in, 12, 12, stroke(0xFFC79A45, .7f));
        float line = h - 51;
        quran(d.ayah()[0], 26, 19, w - 52, line - 19 - 20, 20.5f);
        text(d.ayah()[1], w / 2, line - 9, 12, "alm", 0xFF8A6420, CENTER, w - 80);
        g.drawRect(34, line, w - 34, line + .8f, paint(0xFFC79A45));
        Path star = star(w / 2, line, 6);
        g.drawPath(star, paint(0xFF14604A));
        g.drawPath(star, stroke(0xFFC79A45, 1));
        int green = 0xFF14604A;
        if (d.ready) {
            text(t.prayer(d.next) + " " + t.clock(d.nextAt, true), 30, h - 24, 14.5f, "almb", green, START, w * .45f);
            String left = t.left();
            float cw = width("0:00:00", 16.5f, "almb") + 2;
            clock(w - 30, h - 29, 16.5f, green, END);
            text(left, w - 30 - (d.nextAt - d.now >= 3600000L ? cw : cw * .72f) - 6, h - 24, 14.5f, "almb", green, END, w * .2f);
        } else text(t.setupTitle(), w / 2, h - 24, 14, "almb", green, CENTER, w - 70);
    }

    private void ring() {
        fill(new RadialGradient(w / 2, h * .4f, Math.max(w, h) * .7f, 0xFF12785B, 0xFF05382B, Shader.TileMode.CLAMP));
        stars8(0xFFE8C96E, .12f, 24);
        dial(w / 2, h / 2, 62, 9, 0x8C04291F, 0xFFFFF0B8, 0xFFD9A93F);
        text(t.prayer(d.next), w / 2, h / 2 - 20, 18, "almb", 0xFFF7DD94, CENTER, 92);
        clock(w / 2, h / 2 + 1, 24, Color.WHITE, CENTER);
        text(t.clock(d.nextAt, true), w / 2, h / 2 + 32, 14.5f, "almb", 0xF0FFFFFF, CENTER, 84);
    }

    private void moonToday() {
        fill(linear(0, 0, w * .15f, h, 0xFF1B1030, 0xFF38205A, 0xFF5A2F6D));
        dots(w, h * .68f, 34, 7, 0);
        moon(w / 2, h * .33f, 33);
        text(t.hijriDay(d.hd, d.hm), w / 2, h - 42, 23, "aref", 0xFFF8E3A8, CENTER, w - 20);
        text(t.weekday(d.now) + t.comma() + t.era(d.hy), w / 2, h - 17, 13, "alm", 0xE6FFFFFF, CENTER, w - 20);
    }

    private void leaf() {
        fill(0xFFFBF5E6);
        g.drawRect(0, 0, w, 44, shade(linear(0, 0, 0, 44, 0xFFA5242F, 0xFF7C131F)));
        circle(w * .27f, 8, 3.4f, 0xFFFBF5E6);
        circle(w * .73f, 8, 3.4f, 0xFFFBF5E6);
        g.drawRoundRect(new RectF(7, 50, w - 7, h - 7), 14, 14, stroke(0xFFC79A45, 1));
        float m = 50 + (h - 104) / 2;
        for (float x : new float[]{24, w - 24}) { g.drawPath(star(x, m, 8), stroke(0xFFC79A45, 1.2f)); circle(x, m, 2, 0xFFC79A45); }
        text(t.weekday(d.now), w / 2, 31, 18, "aref", 0xFFFFF3D6, CENTER, w - 30);
        text(t.number(d.hd), w / 2, m + (en ? 17 : 18), en ? 50 : 58, "markazi", 0xFF8E1A26, CENTER, 86);
        text(t.hijriMonth(d.hm) + " " + t.hijriYear(d.hy), w / 2, h - 36, 18, "aref", 0xFF3A2A18, CENTER, w - 32);
        text(t.gregorian(d.now), w / 2, h - 16, 12, "alm", 0xC03A2A18, CENTER, w - 32);
    }

    private void mini() {
        fill(linear(0, 0, w * .5f, h, 0xFF0F8F8A, 0xFF075A5C));
        stars8(Color.WHITE, .14f, 22);
        int[] five = {0, 2, 3, 4, 5};
        float row = (h - 18) / 5;
        for (int i = 0; i < 5; i++) {
            int k = five[i];
            boolean on = k == d.next;
            float m = 9 + row * (i + .5f), r = Math.min(14.5f, row / 2);
            if (on) g.drawRoundRect(new RectF(8, m - r, w - 8, m + r), r, r, paint(0xFFFFF6DD));
            text(t.prayer(k), 19, m + 5.5f, 15.5f, on ? "cairob" : "cairo", on ? 0xFF075A5C : Color.WHITE, START, w * .45f);
            text(t.clock(d.times[k], false), w - 19, m + 5.5f, 15.5f, "almb", on ? 0xFF075A5C : Color.WHITE, END, w * .4f);
        }
    }

    private void bar() {
        fill(linear(0, 0, w, 0, 0xFF5E3517, 0xFF2F1807));
        stars8(0xFFF0C988, .13f, 24);
        float m = h / 2, cx = at(38);
        circle(cx, m, 25, 0x29F0C988);
        g.drawCircle(cx, m, 25, stroke(0x80F0C988, 1));
        mosque(cx, m + 10, .2f, 0xFFFFE3A6);
        float said = text(t.prayer(d.next), 76, m - 9, 19, "cairob", Color.WHITE, START, w * .28f);
        text(t.clock(d.nextAt, true), 76 + said + 6, m - 9, 16, "almb", 0xFFFFE3A6, START, w * .24f);
        text(t.hijriDay(d.hd, d.hm) + " " + t.hijriYear(d.hy), 76, m + 11, 12.5f, "cairo", 0xDCFFFFFF, START, w * .5f);
        clock(w - 24, m - 9, 27, Color.WHITE, END);
        progress(76, m + 19, w - 100, 5, 0x2EFFFFFF, shade(linear(0, 0, w, 0, 0xFFD9A34A, 0xFFFFE9B3)));
    }

    private void mihrab() {
        fill(new RadialGradient(w / 2, h * .2f, Math.max(w, h) * .8f, 0xFF7D1F2B, 0xFF4A0D16, Shader.TileMode.CLAMP));
        stars8(0xFFE8C274, .2f, 30);
        float a = .34f * 332 / (h - 12);
        Path out = arch(24, 12, w - 48, h - 11, a);
        g.drawPath(out, paint(0xFF3A0910));
        Paint gold = shade(linear(0, 0, 0, h, GOLD));
        gold.setStyle(Paint.Style.STROKE);
        gold.setStrokeWidth(2.5f);
        g.drawPath(out, gold);
        gold.setStrokeWidth(.9f);
        g.drawPath(arch(32, 23, w - 64, h - 22, a), gold);
        g.drawPath(star(w / 2, 52, 11), shade(linear(0, 41, 0, 63, GOLD)));
        g.drawPath(star(w / 2, 52, 5), paint(0xFF3A0910));
        text(t.hijriDay(d.hd, d.hm) + " " + t.hijriYear(d.hy), w / 2, 91, 21, "aref", 0xFFF0CF87, CENTER, w * .55f);
        // the phrase and the clock are centred together
        String in = t.prayerIn(d.next);
        float a1 = width(in, 16.5f, "markazi"), all = a1 + 5 + width(d.nextAt - d.now >= 3600000L ? "0:00:00" : "00:00", 18.5f, "almb"), x = (w - all) / 2;
        text(in, x, 118, 16.5f, "markazi", 0xFFFBEED2, START, 160);
        clock(x + a1 + 5, 112.5f, 18.5f, Color.WHITE, START);
        float top = 134, row = (h - 8 - top) / 6;
        for (int k = 0; k < 6; k++) {
            float m = top + row * (k + .5f), r = Math.min(16, row / 2 - 1);
            boolean on = k == d.next;
            if (on) g.drawRoundRect(new RectF(46, m - r, w - 46, m + r), r, r, shade(linear(46, 0, w - 46, 0, 0xFFC8963E, 0xFFF6DC97)));
            text(t.prayer(k), 60, m + 6, 19, "markazi", on ? 0xFF3D0F14 : 0xFFFBEED2, START, w * .35f);
            text(t.clock(d.times[k], true), w - 60, m + 6, 17, "almb", on ? 0xFF3D0F14 : 0xFFFBEED2, END, w * .35f);
        }
    }

    private void all() {
        fill(linear(0, 0, 0, h, 0xFF23160D, 0xFF110A05));
        stars8(0xFFDCA54A, .1f, 30);
        dots(w, 60, 20, 11, 0);
        dial(at(60), 66, 47, 7, 0x4D000000, GOLD[0], GOLD[1]);
        text(t.prayer(d.next), 60, 57, 16, "almb", 0xFFF3CF82, CENTER, 74);
        clock(60, 75, 19, Color.WHITE, CENTER);
        moon(at(w - 52), 60, 28);
        float mid = (107 + w - 88) / 2, wide = w - 88 - 107 - 6;
        text(t.hijriDay(d.hd, d.hm), mid, 53, 24, "aref", 0xFFF3CF82, CENTER, wide);
        text(t.weekday(d.now) + t.comma() + t.era(d.hy), mid, 76, 13, "alm", 0xFFF8EAD0, CENTER, wide);
        text(t.gregorian(d.now), mid, 95, 12, "alm", 0xC0F8EAD0, CENTER, wide);
        float a = 126, b = a + (h - 126 - 24) * .575f;
        RectF box = new RectF(14, a, w - 14, b);
        g.drawRoundRect(box, 18, 18, paint(0x0DFFFFFF));
        g.drawRoundRect(box, 18, 18, stroke(0x73DCA54A, 1));
        float cw = (w - 40 - 8) / 3, row = (b - a - 12) / 2;
        for (int k = 0; k < 6; k++) {
            float x = 20 + (k % 3) * (cw + 4), m = a + 6 + row * (k / 3 + .5f);
            boolean on = k == d.next;
            int col = on ? 0xFF2A1604 : 0xFFF8EAD0;
            if (on) g.drawRoundRect(new RectF(left(x, cw), m - row / 2 + 1, left(x, cw) + cw, m + row / 2 - 1), 13, 13, shade(linear(left(x, cw), 0, left(x, cw) + cw, 0, 0xFFC8963E, 0xFFF6DC97)));
            text(t.prayer(k), x + cw / 2, m - 4, 13.5f, "almb", col, CENTER, cw - 8);
            text(t.clock(d.times[k], true), x + cw / 2, m + 17, 16.5f, "almb", col, CENTER, cw - 8);
        }
        g.drawRoundRect(new RectF(14, b + 10, w - 14, h - 14), 18, 18, paint(0xFFFCF3DC));
        quran(d.ayah()[0], 24, b + 13, w - 48, h - 14 - b - 13 - 21, 18.5f);
        text(d.ayah()[1], w / 2, h - 22, 12, "alm", 0xFF8A6420, CENTER, w - 60);
    }

    /** Shown until the person has chosen a city in the app. */
    private void setup() {
        fill(linear(0, 0, w * .35f, h, 0xFF1C1A17, 0xFF0B0A09));
        stars8(0xFFD8AE55, .13f, 26);
        boolean low = h < 110;
        if (!low) mosque(w / 2, h / 2 - 8, Math.min(.6f, w / 330), 0xFFD8AE55);
        float y = low ? h / 2 - 5 : h / 2 + 22;
        paragraph(t.setupTitle(), y - (low ? 14 : 16), w < 220 ? 14 : 17, 0xFFF3CF82, w - 28);
        if (w >= 220) text(t.setupText(), w / 2, y + 26, 12.5f, "alm", 0xE0FFFFFF, CENTER, w - 28);
    }

    /* ---------- pieces ---------- */

    private void dial(float x, float y, float r, float line, int inside, int a, int b) {
        circle(x, y, r, inside);
        g.drawCircle(x, y, r, stroke(0x24FFFFFF, line));
        Paint p = shade(linear(0, y - r, 0, y + r, a, b));
        p.setStyle(Paint.Style.STROKE);
        p.setStrokeWidth(line);
        p.setStrokeCap(Paint.Cap.ROUND);
        g.drawArc(new RectF(x - r, y - r, x + r, y + r), -90, Math.max(1, 360 * d.progress()), false, p);
    }

    /** A line that fills from the start. */
    private void progress(float x, float y, float len, float thick, int empty, Paint full) {
        float a = left(x, len), part = Math.max(thick, len * d.progress());
        g.drawRoundRect(new RectF(a, y, a + len, y + thick), thick / 2, thick / 2, paint(empty));
        float b = en ? a : a + len - part;
        g.drawRoundRect(new RectF(b, y, b + part, y + thick), thick / 2, thick / 2, full);
    }

    /** The moon as it looks tonight: lit on the right while it grows, on the left while it shrinks; the other way round south of the equator. */
    private void moon(float x, float y, float r) {
        double ph = d.moonAge() / 29.530588853, k = Math.cos(2 * Math.PI * ph);
        circle(x, y, r * 1.35f, 0x12FFE9B0);
        circle(x, y, r * 1.16f, 0x14FFE9B0);
        circle(x, y, r, 0x20FFFFFF);
        Path lit = new Path();
        lit.addArc(new RectF(x - r, y - r, x + r, y + r), -90, 180);
        float rx = (float) Math.abs(k) * r;
        lit.arcTo(new RectF(x - rx, y - r, x + rx, y + r), 90, k > 0 ? -180 : 180);
        lit.close();
        if (ph >= .5 != d.south) { Matrix m = new Matrix(); m.setScale(-1, 1, x, y); lit.transform(m); }
        g.save();
        g.clipPath(lit);
        RadialGradient light = new RadialGradient(x - r * .2f, y - r * .3f, r * 1.5f, new int[]{0xFFFFFDF0, 0xFFF3E2AE, 0xFFD9BB74}, new float[]{0, .7f, 1}, Shader.TileMode.CLAMP);
        g.drawPath(lit, shade(light));
        float[][] spots = {{-.35f, -.25f, .2f}, {-.05f, .35f, .26f}, {-.55f, .25f, .11f}, {.1f, -.5f, .12f}, {.45f, .1f, .16f}};
        for (float[] s : spots) circle(x + r * s[0], y + r * s[1], r * s[2], 0x47B9975A);
        g.restore();
        g.drawPath(lit, stroke(0xFFF3E2AE, r * .02f)); // softens the clipped edge
    }

    private void mosque(float x, float y, float s, int color) {
        Path p = svg("M-95 2V-14H-62V-22H-34V-26H34V-22H62V-14H95V2Z");
        dome(p, 0, -26, 22); dome(p, -48, -21, 11); dome(p, 48, -21, 11); dome(p, -78, -13, 8); dome(p, 78, -13, 8);
        minaret(p, -66, 82, 6); minaret(p, 66, 82, 6); minaret(p, -92, 58, 5); minaret(p, 92, 58, 5);
        g.save();
        g.translate(x, y);
        g.scale(s, s);
        g.drawPath(p, paint(color));
        g.restore();
    }

    private static void dome(Path p, float x, float y, float r) {
        p.moveTo(x - r, y);
        p.cubicTo(x - r * 1.25f, y - r * .85f, x - r * .25f, y - r * 1.05f, x, y - r * 1.55f);
        p.cubicTo(x + r * .25f, y - r * 1.05f, x + r * 1.25f, y - r * .85f, x + r, y);
        p.close();
        p.addRect(x - .6f, y - r * 1.9f, x + .6f, y - r * 1.5f, Path.Direction.CW);
    }

    private static void minaret(Path p, float x, float h, float w) {
        float y = 2;
        p.addRect(x - w / 2, y - h * .62f, x + w / 2, y, Path.Direction.CW);
        p.addRect(x - w * .75f, y - h * .66f, x + w * .75f, y - h * .62f, Path.Direction.CW);
        p.addRect(x - w * .33f, y - h * .84f, x + w * .33f, y - h * .66f, Path.Direction.CW);
        p.addRect(x - w * .53f, y - h * .865f, x + w * .53f, y - h * .84f, Path.Direction.CW);
        p.moveTo(x - w * .33f, y - h * .865f);
        p.quadTo(x, y - h * .93f, x, y - h);
        p.quadTo(x, y - h * .93f, x + w * .33f, y - h * .865f);
        p.close();
    }

    /** A pointed arch; k: how much of the height the curve takes. */
    private static Path arch(float x, float y, float w, float h, float k) {
        Path p = new Path();
        float s = h * k;
        p.moveTo(x, y + h);
        p.lineTo(x, y + s);
        p.cubicTo(x, y + s * .45f, x + w * .36f, y + s * .38f, x + w / 2, y);
        p.cubicTo(x + w * .64f, y + s * .38f, x + w, y + s * .45f, x + w, y + s);
        p.lineTo(x + w, y + h);
        p.close();
        return p;
    }

    private static Path star(float x, float y, float r) {
        Path p = new Path();
        for (int i = 0; i < 16; i++) {
            double a = Math.PI * i / 8 - Math.PI / 2, q = i % 2 == 0 ? r : r * .765;
            float px = (float) (x + q * Math.cos(a)), py = (float) (y + q * Math.sin(a));
            if (i == 0) p.moveTo(px, py); else p.lineTo(px, py);
        }
        p.close();
        return p;
    }

    /** The eight-pointed star pattern behind most designs. */
    private void stars8(int color, float alpha, float s) {
        Path p = new Path();
        for (float y = 0; y < h; y += s) for (float x = 0; x < w; x += s) {
            p.addPath(star(x + s / 2, y + s / 2, s * .36f));
            float a = s * .14f, b = s * .86f, m = s / 2, e = s * .245f, f = s * .755f;
            float[][] l = {{m, 0, m, a}, {m, s, m, b}, {0, m, a, m}, {s, m, b, m}, {0, 0, e, e}, {s, 0, f, e}, {0, s, e, f}, {s, s, f, f}};
            for (float[] q : l) { p.moveTo(x + q[0], y + q[1]); p.lineTo(x + q[2], y + q[3]); }
        }
        g.drawPath(p, stroke((color & 0xFFFFFF) | (Math.round(alpha * 255) << 24), .8f));
    }

    /** Stars. Above clear they keep to the middle, away from the words at both sides. */
    private void dots(float w, float h, int n, long seed, float clear) {
        long a = seed;
        float[] r = new float[4];
        for (int i = 0; i < n; i++) {
            for (int j = 0; j < 4; j++) { a = a * 16807 % 2147483647L; r[j] = a / 2147483647f; }
            if (r[1] * h < clear && Math.abs(r[0] - .5f) > .1f) continue;
            circle(r[0] * w, r[1] * h, .4f + r[2] * .8f, ((int) (255 * (.3f + r[3] * .6f)) << 24) | 0xFFFFFF);
        }
    }

    /** The ayah, as large as fits, with the divine name in red. A long one ends with "…" and opens in full in the app. */
    private void quran(String s, float x, float y, float width, float height, float size) {
        TextPaint p = font("hafs", size, 0xFF2B2013);
        StaticLayout l = null;
        for (float z = size; z >= 13; z -= .5f) {
            p.setTextSize(z);
            l = lay(s, p, width);
            if (l.getHeight() <= height) break;
        }
        while (l.getHeight() > height && s.lastIndexOf(' ') > 0) {
            s = s.substring(0, s.lastIndexOf(' '));
            l = lay(s + "\u2026", p, width);
        }
        g.save();
        g.translate(x, y + (height - l.getHeight()) / 2);
        l.draw(g);
        g.restore();
    }

    private static StaticLayout lay(String s, TextPaint p, float width) {
        SpannableString q = new SpannableString(s);
        Matcher m = Pattern.compile("\\S+").matcher(s);
        while (m.find()) if (NAME.matcher(MARKS.matcher(m.group()).replaceAll("")).matches()) q.setSpan(new ForegroundColorSpan(0xFFB3202C), m.start(), m.end(), 0);
        // even lines: no single word left alone on the last one
        int full = lines(q, p, (int) width).getLineCount(), narrow = (int) width;
        while (full > 1 && full < 4 && narrow > width * .5f && lines(q, p, narrow - 6).getLineCount() == full) narrow -= 6;
        StaticLayout best = lines(q, p, narrow);
        if (narrow == (int) width) return best;
        return new StaticLayout(broken(q, best), p, (int) width, Layout.Alignment.ALIGN_CENTER, 1, 0, false);
    }

    private static CharSequence broken(SpannableString q, StaticLayout l) {
        android.text.SpannableStringBuilder b = new android.text.SpannableStringBuilder(q);
        for (int i = 0; i < l.getLineCount() - 1; i++) {
            int e = l.getLineEnd(i);
            if (e > 0 && b.charAt(e - 1) == ' ') b.replace(e - 1, e, "\n");
        }
        return b;
    }

    private static StaticLayout lines(CharSequence q, TextPaint p, int width) { return new StaticLayout(q, p, width, Layout.Alignment.ALIGN_CENTER, 1, 0, false); }

    private void paragraph(String s, float y, float size, int color, float width) {
        StaticLayout l = lines(s, font("almb", size, color), (int) width);
        g.save();
        g.translate((w - (int) width) / 2, y);
        l.draw(g);
        g.restore();
    }

    /** The countdown: a live clock on the phone, or drawn when this is a sample. x from the start, y the middle of the digits. */
    private void clock(float x, float y, float size, int color, int align) {
        if (sample) { text(d.countdown(), x, y + size * .36f, size, "almb", color, align, w); return; }
        count = new Count();
        count.x = at(x) * u;
        count.y = y * u;
        count.size = size * u;
        count.color = color;
        count.align = en ? -align : align;
    }

    /** x from the start, y the line the letters stand on. Shrinks to fit max. Returns the width. */
    private float text(String s, float x, float y, float size, String font, int color, int align, float max) {
        TextPaint p = font(font, size, color);
        float n = p.measureText(s);
        if (n > max) { p.setTextSize(size * max / n); n = p.measureText(s); }
        float a = at(x);
        int side = en ? -align : align;
        g.drawText(s, side == 0 ? a - n / 2 : side > 0 ? a - n : a, y, p);
        return n;
    }

    private float width(String s, float size, String font) { return font(font, size, 0).measureText(s); }

    private TextPaint font(String name, float size, int color) {
        TextPaint p = new TextPaint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG);
        synchronized (FONTS) {
            Typeface f = FONTS.get(name);
            if (f == null) FONTS.put(name, f = Typeface.createFromAsset(c.getAssets(), "w/" + name + ".ttf"));
            p.setTypeface(f);
        }
        p.setTextSize(size);
        p.setColor(color);
        p.setTextLocale(en ? Locale.ENGLISH : new Locale("ar"));
        return p;
    }

    private float at(float x) { return en ? x : w - x; }
    /** Left edge of a box that begins x from the start. */
    private float left(float x, float width) { return en ? x : w - x - width; }

    private static Path svg(String s) { return androidx.core.graphics.PathParser.createPathFromPathData(s); }
    private void circle(float x, float y, float r, int color) { g.drawCircle(x, y, r, paint(color)); }
    private void fill(Shader s) { g.drawRect(0, 0, w, h, shade(s)); }
    private void fill(int color) { g.drawRect(0, 0, w, h, paint(color)); }
    private static Paint paint(int color) { Paint p = new Paint(Paint.ANTI_ALIAS_FLAG); p.setColor(color); return p; }
    private static Paint stroke(int color, float width) { Paint p = paint(color); p.setStyle(Paint.Style.STROKE); p.setStrokeWidth(width); return p; }
    private static Paint shade(Shader s) { Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.DITHER_FLAG); p.setShader(s); return p; }
    private static LinearGradient linear(float x0, float y0, float x1, float y1, int... colors) { return new LinearGradient(x0, y0, x1, y1, colors, null, Shader.TileMode.CLAMP); }
}
