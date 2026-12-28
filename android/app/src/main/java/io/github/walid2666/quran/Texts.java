package io.github.walid2666.quran;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/** Every text the phone shows outside the web app, in the app's language. No Android classes here, so it can be tested on a computer. */
public final class Texts {
    private static final String[] AR = {"الفجر", "الشروق", "الظهر", "العصر", "المغرب", "العشاء"};
    private static final String[] EN = {"Fajr", "Sunrise", "Dhuhr", "Asr", "Maghrib", "Isha"};
    /** Same spelling as the app (data/en.json). */
    static final String[] SURAHS = {
            "Al-Fatihah", "Al-Baqarah", "Al Imran", "An-Nisa", "Al-Ma'idah", "Al-An'am", "Al-A'raf", "Al-Anfal", "At-Tawbah", "Yunus", "Hud",
            "Yusuf", "Ar-Ra'd", "Ibrahim", "Al-Hijr", "An-Nahl", "Al-Isra", "Al-Kahf", "Maryam", "Ta-Ha", "Al-Anbiya", "Al-Hajj",
            "Al-Mu'minun", "An-Nur", "Al-Furqan", "Ash-Shu'ara", "An-Naml", "Al-Qasas", "Al-Ankabut", "Ar-Rum", "Luqman", "As-Sajdah",
            "Al-Ahzab", "Saba", "Fatir", "Ya-Sin", "As-Saffat", "Sad", "Az-Zumar", "Ghafir", "Fussilat", "Ash-Shura", "Az-Zukhruf",
            "Ad-Dukhan", "Al-Jathiyah", "Al-Ahqaf", "Muhammad", "Al-Fath", "Al-Hujurat", "Qaf", "Adh-Dhariyat", "At-Tur", "An-Najm",
            "Al-Qamar", "Ar-Rahman", "Al-Waqi'ah", "Al-Hadid", "Al-Mujadilah", "Al-Hashr", "Al-Mumtahanah", "As-Saff", "Al-Jumu'ah",
            "Al-Munafiqun", "At-Taghabun", "At-Talaq", "At-Tahrim", "Al-Mulk", "Al-Qalam", "Al-Haqqah", "Al-Ma'arij", "Nuh", "Al-Jinn",
            "Al-Muzzammil", "Al-Muddaththir", "Al-Qiyamah", "Al-Insan", "Al-Mursalat", "An-Naba", "An-Nazi'at", "Abasa", "At-Takwir",
            "Al-Infitar", "Al-Mutaffifin", "Al-Inshiqaq", "Al-Buruj", "At-Tariq", "Al-A'la", "Al-Ghashiyah", "Al-Fajr", "Al-Balad",
            "Ash-Shams", "Al-Layl", "Ad-Duha", "Ash-Sharh", "At-Tin", "Al-Alaq", "Al-Qadr", "Al-Bayyinah", "Az-Zalzalah", "Al-Adiyat",
            "Al-Qari'ah", "At-Takathur", "Al-Asr", "Al-Humazah", "Al-Fil", "Quraysh", "Al-Ma'un", "Al-Kawthar", "Al-Kafirun", "An-Nasr",
            "Al-Masad", "Al-Ikhlas", "Al-Falaq", "An-Nas"};

    private final boolean en;

    public Texts(boolean en) { this.en = en; }

    private String t(String ar, String english) { return en ? english : ar; }

    public String prayer(int k) { return (en ? EN : AR)[k]; }
    public String adhanNow(int k) { return t("حان الآن موعد أذان ", "Time for the ") + prayer(k) + t("", " adhan"); }
    public String adhanSoon(int k, int min) { return en ? prayer(k) + " adhan in " + minutes(min) : "بعد " + minutes(min) + " يحين أذان " + prayer(k); }
    public String stopAdhan() { return t("إيقاف الأذان", "Stop the adhan"); }

    public String channelAdhan() { return t("الأذان", "Adhan"); }
    public String channelBackup() { return t("الأذان (تنبيه احتياطي)", "Adhan (backup alert)"); }
    public String channelBefore() { return t("تنبيه قبل الأذان", "Alert before the adhan"); }
    public String channelSetup() { return t("إعداد الأذان", "Adhan setup"); }

    public String synced() { return t("تم تفعيل الأذان في التطبيق، وسيعمل حتى وهو مغلق", "The adhan is on, and it will play even when the app is closed"); }
    public String notSynced() { return t("تعذّر حفظ إعدادات الأذان", "The adhan settings could not be saved"); }
    public String allowExact() { return t("اسمح للتطبيق بضبط المنبّهات ليأتي الأذان في وقته بالضبط", "Allow the app to set alarms, so the adhan comes exactly on time"); }
    public String lateTitle() { return t("الأذان قد يتأخر أو يأتي بلا صوت", "The adhan may be late or silent"); }
    public String lateText() { return t("اضغط هنا واسمح للتطبيق بـ«المنبهات والتذكيرات»", "Tap here and allow “Alarms & reminders”"); }
    public String lateLong() {
        return t("أندرويد يمنع الأذان في وقته بالضبط حتى تسمح للتطبيق بـ«المنبهات والتذكيرات». اضغط هنا وفعّل الخيار.",
                "Android holds back the exact adhan time until you allow “Alarms & reminders” for this app. Tap here and turn it on.");
    }


    /** «بعد ١٥ دقيقة» with correct Arabic number agreement. */
    public String minutes(int m) {
        if (en) return m == 1 ? "1 minute" : m + " minutes";
        if (m == 1) return "دقيقة واحدة";
        if (m == 2) return "دقيقتين";
        return digits(String.valueOf(m)) + (m >= 3 && m <= 10 ? " دقائق" : " دقيقة");
    }

    /* ----- home screen widgets ----- */
    private static final String[] HIJRI_AR = {"محرّم", "صفر", "ربيع الأول", "ربيع الآخر", "جمادى الأولى", "جمادى الآخرة", "رجب", "شعبان", "رمضان", "شوّال", "ذو القعدة", "ذو الحجة"};
    private static final String[] HIJRI_EN = {"Muharram", "Safar", "Rabi I", "Rabi II", "Jumada I", "Jumada II", "Rajab", "Shaban", "Ramadan", "Shawwal", "Dhul-Qadah", "Dhul-Hijjah"};

    /** m counts from 0. */
    public String hijriMonth(int m) { return (en ? HIJRI_EN : HIJRI_AR)[m]; }
    public String hijriDay(int d, int m) { return digits(d + " ") + hijriMonth(m); }
    public String hijriYear(int y) { return digits(String.valueOf(y)); }
    public String era(int y) { return hijriYear(y) + t(" هـ", " AH"); }
    public String weekday(long at) { return format("EEEE", at); }
    public String gregorian(long at) { return digits(format("d MMMM yyyy", at)); }
    /** Three letters in English, without «ال» in Arabic, to fit seven side by side. */
    public String shortDay(long at) { return en ? format("EEE", at) : weekday(at).replaceFirst("^ال", ""); }
    public String gregorianMonth(long at) { return digits(format("MMMM yyyy", at)); }
    public String gregorianShort(long at) { return digits(format("d MMMM", at)); }
    public String dayOf(long at) { return digits(format("d", at)); }
    public String prayersTitle() { return t("مواقيت الصلاة", "PRAYER TIMES"); }
    public String nextIs(int k) { return en ? "NEXT  " + prayer(k).toUpperCase(Locale.ENGLISH) : "القادمة: " + prayer(k); }
    public String capitals(String s) { return en ? s.toUpperCase(Locale.ENGLISH) : s; }
    /** The list of languages a widget can be set to; the same in every language. */
    public static String[] languageChoices() { return new String[]{"العربية", "English", "مثل لغة التطبيق · Same as the app"}; }
    public static String languageTitle() { return "لغة الودجت · Widget language"; }
    public String comma() { return t("، ", ", "); }
    public String number(int n) { return digits(String.valueOf(n)); }
    private String format(String f, long at) { return new SimpleDateFormat(f, en ? Locale.ENGLISH : new Locale("ar", "EG")).format(new Date(at)); }

    /** Clock time in the phone's own digits, the same ones the phone uses for the running countdown. half: with ص/م. */
    public String clock(long at, boolean half) {
        java.util.Calendar c = java.util.Calendar.getInstance();
        c.setTimeInMillis(at);
        int h = c.get(java.util.Calendar.HOUR), m = c.get(java.util.Calendar.MINUTE);
        String s = phoneDigits((h == 0 ? 12 : h) + ":" + (m < 10 ? "0" : "") + m);
        if (!half) return s;
        boolean am = c.get(java.util.Calendar.AM_PM) == java.util.Calendar.AM;
        return s + (en ? (am ? " AM" : " PM") : (am ? " ص" : " م"));
    }
    public static String phoneDigits(String s) {
        char zero = java.text.DecimalFormatSymbols.getInstance().getZeroDigit();
        StringBuilder b = new StringBuilder();
        for (char ch : s.toCharArray()) b.append(ch >= '0' && ch <= '9' ? (char) (zero + (ch - '0')) : ch);
        return b.toString();
    }
    public String leftUntil(int k) { return en ? "Until " + prayer(k) : "باقي على " + prayer(k); }
    public String prayerIn(int k) { return en ? prayer(k) + " in" : prayer(k) + " بعد"; }
    public String left() { return t("باقي", "Left"); }
    public String leftToAdhan() { return t("باقي على الأذان", "left to the adhan"); }
    public String nextLabel() { return t("الصلاة القادمة", "Next prayer"); }
    public String setupTitle() { return t("اختر مدينتك لتظهر المواقيت", "Choose your city to see the times"); }
    public String setupText() { return t("اضغط هنا واختر الدولة والمدينة، وسيظهر كل شيء وحده", "Tap here and choose your country and city"); }
    /** Shown if the Quran text cannot be read. */
    public String[] calmAyah() { return new String[]{"أَلَا بِذِكۡرِ ٱللَّهِ تَطۡمَئِنُّ ٱلۡقُلُوبُ", ayahRef(12, "الرعد", 28)}; }
    /** s counts from 0, ayah from 1. */
    public String ayahRef(int s, String arabicName, int ayah) { return en ? "Surah " + SURAHS[s] + ", " + ayah : digits("سورة " + arabicName + "، آية " + ayah); }

    public boolean isEnglish() { return en; }

    String digits(String s) {
        if (en) return s;
        StringBuilder b = new StringBuilder();
        for (char ch : s.toCharArray()) b.append(ch >= '0' && ch <= '9' ? (char) ('٠' + (ch - '0')) : ch);
        return b.toString();
    }
}
