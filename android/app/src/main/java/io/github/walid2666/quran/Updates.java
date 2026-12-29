package io.github.walid2666.quran;

import android.content.Context;

import com.google.android.play.core.appupdate.AppUpdateManagerFactory;
import com.google.android.play.core.install.model.UpdateAvailability;

/**
 * Asks Google Play, each time the app opens, whether a newer version waits for this phone. The answer comes after the page
 * is on its way, so it is kept and told to the web app at the next opening (see LauncherActivity.stamp), which shows the message.
 * A copy that did not come from Google Play gets no answer, and says nothing.
 */
final class Updates {
    static void check(Context c) {
        final Context app = c.getApplicationContext();
        try {
            AppUpdateManagerFactory.create(app).getAppUpdateInfo().addOnSuccessListener(i ->
                    note(app, i.updateAvailability() == UpdateAvailability.UPDATE_AVAILABLE ? i.availableVersionCode() : 0));
        } catch (RuntimeException | LinkageError ignored) { }
    }

    static void note(Context c, int code) { Prefs.sp(c).edit().putInt("play", code).apply(); }

    /** The version of this copy of the app. */
    static int mine(Context c) {
        try { return c.getPackageManager().getPackageInfo(c.getPackageName(), 0).versionCode; } catch (Exception e) { return 0; }
    }

    /** The newer version that waits on Google Play, or 0. Once it is installed the kept answer no longer counts. */
    static int waiting(Context c) {
        int p = Prefs.sp(c).getInt("play", 0), m = mine(c);
        return m > 0 && p > m ? p : 0;
    }
}
