package dev.openhut.app;

import android.os.Bundle;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.Logger;
import java.lang.reflect.Method;
import java.util.Collections;

public class MainActivity extends BridgeActivity {
    // Capacitor injects its bridge and plugins only into the app's own page; the hut's pages need them too, as on iOS.
    // ponytail: reads Capacitor's private getJSInjector, so recheck after upgrading @capacitor/android.
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) return;
        try {
            Method build = Bridge.class.getDeclaredMethod("getJSInjector");
            build.setAccessible(true);
            Object injector = build.invoke(bridge);
            String script = (String) injector.getClass().getMethod("getScriptString").invoke(injector);
            String guarded = "if (location.origin !== 'https://localhost') {\n" + script + "\n}";
            WebViewCompat.addDocumentStartJavaScript(bridge.getWebView(), guarded, Collections.singleton("*"));
        } catch (Exception error) {
            Logger.error("Couldn't give the hut's pages the native bridge", error);
        }
    }
}
