# The page calls these by name through window.BotecoHost.
-keepclassmembers class io.github.veigapunk.botecosueca.HostBridge {
    @android.webkit.JavascriptInterface <methods>;
}
