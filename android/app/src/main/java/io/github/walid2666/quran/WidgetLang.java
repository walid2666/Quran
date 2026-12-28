package io.github.walid2666.quran;

import android.app.Activity;
import android.app.AlertDialog;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.os.Bundle;

/** The settings of one widget: its language. The phone opens it from a long press on the widget. */
public class WidgetLang extends Activity {
    static final String[] KEYS = {"ar", "en", "app"};

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        final int id = getIntent().getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        // closing it without a choice keeps the widget as it is
        setResult(RESULT_OK, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id));
        if (id == AppWidgetManager.INVALID_APPWIDGET_ID) { finish(); return; }
        String now = Widgets.chosen(this, id);
        if (now.isEmpty()) {
            now = "app";
            for (Widgets.Base w : Widgets.LIST) for (int i : Widgets.ids(this, w)) if (i == id && w.lang() != null) now = w.lang();
        }
        int at = now.equals("ar") ? 0 : now.equals("en") ? 1 : 2;
        new AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Light_Dialog_Alert).setTitle(Texts.languageTitle())
                .setSingleChoiceItems(Texts.languageChoices(), at, (d, i) -> { choose(id, i); d.dismiss(); })
                .setOnDismissListener(d -> finish()).show();
    }

    void choose(int id, int i) {
        Prefs.sp(this).edit().putString("lang_" + id, KEYS[i]).apply();
        Widgets.refresh(getApplicationContext());
    }
}
