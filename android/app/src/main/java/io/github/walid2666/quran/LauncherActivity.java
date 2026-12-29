/*
 * Copyright 2020 Google Inc.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *      http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
package io.github.walid2666.quran;

import android.content.pm.ActivityInfo;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.widget.ImageView;



public class LauncherActivity
        extends com.google.androidbrowserhelper.trusted.LauncherActivity {
    

    

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        try { Health.check(this); AdhanScheduler.schedule(this); } catch (Exception ignored) { }
        Updates.check(this);
        // Setting an orientation crashes the app due to the transparent background on Android 8.0
        // Oreo and below. We only set the orientation on Oreo and above. This only affects the
        // splash screen and Chrome will still respect the orientation.
        // See https://github.com/GoogleChromeLabs/bubblewrap/issues/496 for details.
        if (Build.VERSION.SDK_INT > Build.VERSION_CODES.O) {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_USER_PORTRAIT);
        } else {
            setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        }
    }

    // The splash is a full-screen picture, the same one the app shows with its loading bar.
    @Override
    protected ImageView.ScaleType getSplashImageScaleType() {
        return ImageView.ScaleType.CENTER_CROP;
    }

    @Override
    protected Uri getLaunchingUrl() {
        return stamp(this, super.getLaunchingUrl());
    }

    /** Tells the web app what is stored here (s: 0 nothing, 1 the place for the widgets, 2 the adhan too), when this opening was, the version of this copy (v) and a newer one waiting on Google Play (u, 0 none). */
    static Uri stamp(android.content.Context c, Uri uri) {
        try {
            if ("1".equals(uri.getQueryParameter("twa")) && uri.getQueryParameter("t") == null) {
                Uri.Builder b = uri.buildUpon().clearQuery();
                boolean city = uri.getQueryParameter("city") != null && !Prefs.ready(c); // the tap came from a widget that shows a guessed city
                for (String k : uri.getQueryParameterNames()) if (!k.equals("city")) b.appendQueryParameter(k, uri.getQueryParameter(k));
                b.appendQueryParameter("w", "1").appendQueryParameter("s", Prefs.adhan(c) ? "2" : Prefs.ready(c) ? "1" : "0").appendQueryParameter("t", String.valueOf(System.currentTimeMillis()))
                        .appendQueryParameter("v", String.valueOf(Updates.mine(c))).appendQueryParameter("u", String.valueOf(Updates.waiting(c)));
                if (city) b.appendQueryParameter("city", "1");
                return b.build();
            }
        } catch (RuntimeException ignored) { }
        return uri;
    }
}
