package io.github.veigapunk.botecosueca;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.webkit.JavascriptInterface;

import java.util.Locale;

/** window.BotecoHost: the only object the app injects into the page. */
final class HostBridge {
    static final String NAME = "BotecoHost";
    private static final int MAX_SHARE_CHARS = 4000;
    private static final String PREFS = "boteco-host";
    private static final String KEY_LANG = "lang";

    private final Activity activity;

    HostBridge(Activity activity) {
        this.activity = activity;
    }

    /** Keeps the game's language ('en' or 'pt') for native strings; anything else is ignored. */
    @JavascriptInterface
    public void setLanguage(String lang) {
        if (!"en".equals(lang) && !"pt".equals(lang)) return;
        activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putString(KEY_LANG, lang).apply();
    }

    /** The language the game chose ('en' or 'pt'), or null when it has not chosen and the phone's stays. */
    private static String language(Context context) {
        String lang = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY_LANG, null);
        return "en".equals(lang) || "pt".equals(lang) ? lang : null;
    }

    /** Context to read strings from in the game's language (or the phone's); pass getString() to dialogs and toasts. */
    static Context localized(Context base) {
        String lang = language(base);
        if (lang == null) return base;
        Configuration config = new Configuration(base.getResources().getConfiguration());
        config.setLocale(Locale.forLanguageTag(lang));
        return base.createConfigurationContext(config);
    }

    /** Android keeps a channel's first name for good, so each chosen language gets its own channel id. */
    static String channelId(Context context) {
        String lang = language(context);
        return lang == null ? "room" : "room-" + lang;
    }

    /** Opens the Android share sheet with the given text. */
    @JavascriptInterface
    public void share(String text) {
        if (text == null || text.isEmpty()) return;
        final String body = text.length() > MAX_SHARE_CHARS ? text.substring(0, MAX_SHARE_CHARS) : text;
        activity.runOnUiThread(() -> {
            if (activity.isFinishing() || activity.isDestroyed()) return;
            Intent send = new Intent(Intent.ACTION_SEND)
                    .setType("text/plain")
                    .putExtra(Intent.EXTRA_TEXT, body);
            try {
                activity.startActivity(Intent.createChooser(send, localized(activity).getString(R.string.share_title)));
            } catch (ActivityNotFoundException ignored) {
                // No share target at all: nothing to open.
            }
        });
    }
}
