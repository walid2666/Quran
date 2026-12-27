package io.github.walid2666.quran;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import com.google.ads.mediation.admob.AdMobAdapter;
import com.google.android.gms.ads.AdError;
import com.google.android.gms.ads.AdRequest;
import com.google.android.gms.ads.FullScreenContentCallback;
import com.google.android.gms.ads.LoadAdError;
import com.google.android.gms.ads.MobileAds;
import com.google.android.gms.ads.RequestConfiguration;
import com.google.android.gms.ads.interstitial.InterstitialAd;
import com.google.android.gms.ads.interstitial.InterstitialAdLoadCallback;
import com.google.android.gms.ads.rewarded.RewardedAd;
import com.google.android.gms.ads.rewarded.RewardedAdLoadCallback;
import com.google.android.ump.ConsentInformation;
import com.google.android.ump.ConsentRequestParameters;
import com.google.android.ump.UserMessagingPlatform;

/**
 * Shows one full-screen ad over the web app, then closes.
 * quranapp://ad?k=full: between two quiz rounds, at most once in six hours.
 * quranapp://ad?k=rew&n=CODE: the person chose to watch an ad to open a theme for a day; when it is
 * watched to the end the web app is opened with the same code (adr=CODE), which is how it knows.
 * Any page can open this address, so the limits are kept here too, not only in the web app.
 * Ads are rated G, not personalized, and silent.
 */
public class AdActivity extends Activity {
    private static final long GAP = 6 * 3600_000L, DAY = 24 * 3600_000L;
    private static final int REWARDS_A_DAY = 5;

    private final Handler h = new Handler(Looper.getMainLooper());
    private final Runnable giveUp = this::noAd;
    private boolean rewarded, en, done, asked, earned;
    private String code;
    private SharedPreferences sp;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        Uri u = getIntent().getData();
        String k = u == null ? null : u.getQueryParameter("k");
        code = u == null ? null : u.getQueryParameter("n");
        en = u != null && "en".equals(u.getQueryParameter("l"));
        rewarded = "rew".equals(k);
        sp = getSharedPreferences("ads", MODE_PRIVATE);
        if (saved != null || !(rewarded ? code != null && code.matches("[a-z0-9]{6,32}") : "full".equals(k)) || !allowed()) { finish(); return; }
        setContentView(waiting());
        h.postDelayed(giveUp, 8000);
        ConsentInformation ci = UserMessagingPlatform.getConsentInformation(this);
        ci.requestConsentInfoUpdate(this, new ConsentRequestParameters.Builder().build(), () -> {
            if (over()) return;
            // the consent question may be on the screen for as long as the person needs
            if (ci.getConsentStatus() == ConsentInformation.ConsentStatus.REQUIRED) h.removeCallbacks(giveUp);
            UserMessagingPlatform.loadAndShowConsentFormIfRequired(this, e -> start(ci));
        }, e -> start(ci));
    }

    private boolean allowed() {
        long now = System.currentTimeMillis();
        if (!rewarded) return Math.abs(now - sp.getLong("full", 0)) >= GAP;
        return now / DAY != sp.getLong("rewDay", 0) || sp.getInt("rewN", 0) < REWARDS_A_DAY;
    }

    private void count() {
        long now = System.currentTimeMillis(), day = now / DAY;
        if (!rewarded) { sp.edit().putLong("full", now).apply(); return; }
        sp.edit().putInt("rewN", day == sp.getLong("rewDay", 0) ? sp.getInt("rewN", 0) + 1 : 1).putLong("rewDay", day).apply();
    }

    private boolean over() { return done || isFinishing() || isDestroyed(); }

    private void start(ConsentInformation ci) {
        if (over() || asked) return;
        boolean debug = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        if (!ci.canRequestAds() && !debug) { noAd(); return; }
        asked = true;
        h.removeCallbacks(giveUp);
        h.postDelayed(giveUp, rewarded ? 20000 : 6000);
        MobileAds.setRequestConfiguration(new RequestConfiguration.Builder()
                .setMaxAdContentRating(RequestConfiguration.MAX_AD_CONTENT_RATING_G).build());
        new Thread(() -> MobileAds.initialize(getApplicationContext(), s -> runOnUiThread(this::load))).start();
    }

    private void load() {
        if (over()) return;
        MobileAds.setAppMuted(true);
        Bundle x = new Bundle();
        x.putString("npa", "1");
        AdRequest r = new AdRequest.Builder().addNetworkExtrasBundle(AdMobAdapter.class, x).build();
        if (rewarded) RewardedAd.load(this, getString(R.string.adRewarded), r, new RewardedAdLoadCallback() {
            @Override public void onAdLoaded(RewardedAd ad) {
                if (over()) return;
                showing();
                ad.setFullScreenContentCallback(end);
                ad.show(AdActivity.this, i -> earned = true);
            }
            @Override public void onAdFailedToLoad(LoadAdError e) { noAd(); }
        });
        else InterstitialAd.load(this, getString(R.string.adFull), r, new InterstitialAdLoadCallback() {
            @Override public void onAdLoaded(InterstitialAd ad) {
                if (over()) return;
                showing();
                ad.setFullScreenContentCallback(end);
                ad.show(AdActivity.this);
            }
            @Override public void onAdFailedToLoad(LoadAdError e) { noAd(); }
        });
    }

    private void showing() { done = true; h.removeCallbacks(giveUp); }

    private final FullScreenContentCallback end = new FullScreenContentCallback() {
        @Override public void onAdShowedFullScreenContent() { count(); }
        @Override public void onAdFailedToShowFullScreenContent(AdError e) { done = false; noAd(); }
        @Override public void onAdDismissedFullScreenContent() {
            if (earned) startActivity(new Intent(AdActivity.this, LauncherActivity.class).setAction(Intent.ACTION_VIEW)
                    .setData(Uri.parse(getString(R.string.launchUrl) + "&adr=" + code + "#profile"))
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            finish();
        }
    };

    private void noAd() {
        if (over()) return;
        done = true;
        h.removeCallbacks(giveUp);
        if (rewarded) Toast.makeText(this, en ? "No ad is available now. Try again later" : "لا يتوفر إعلان الآن. حاول لاحقًا", Toast.LENGTH_LONG).show();
        finish();
    }

    @Override
    protected void onDestroy() { h.removeCallbacksAndMessages(null); super.onDestroy(); }

    private View waiting() {
        LinearLayout l = new LinearLayout(this);
        l.setOrientation(LinearLayout.VERTICAL);
        l.setGravity(Gravity.CENTER);
        l.setBackgroundColor(Color.parseColor("#0E162B"));
        TextView t = new TextView(this);
        t.setText(en ? "Loading an ad…" : "جارٍ تحميل الإعلان…");
        t.setTextColor(Color.WHITE);
        t.setTextSize(17);
        t.setGravity(Gravity.CENTER);
        int p = Math.round(16 * getResources().getDisplayMetrics().density);
        t.setPadding(p, p, p, p);
        Button b = new Button(this);
        b.setText(en ? "Close" : "إغلاق");
        b.setOnClickListener(v -> { done = true; finish(); });
        ViewGroup.LayoutParams w = new ViewGroup.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        l.addView(new ProgressBar(this), w);
        l.addView(t, w);
        l.addView(b, w);
        return l;
    }
}
