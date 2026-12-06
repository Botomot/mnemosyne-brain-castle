-keepattributes JavascriptInterface
-keepclassmembers class com.braincastle.launcher.bridge.CastleJsBridge {
    @android.webkit.JavascriptInterface <methods>;
}
-keep class com.braincastle.launcher.data.entity.** { *; }
