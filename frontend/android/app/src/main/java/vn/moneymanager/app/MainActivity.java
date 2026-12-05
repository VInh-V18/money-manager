package vn.moneymanager.app;

import android.os.Bundle;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.webkit.WebSettingsCompat;
import androidx.webkit.WebViewFeature;
import com.getcapacitor.BridgeActivity;

/**
 * Activity chinh cua app Android. BridgeActivity (Capacitor) mo ban build web (dist) trong WebView
 * va noi cac plugin native; o day chi bat them passkey cho WebView.
 */
public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        enablePasskeys();
    }

    /**
     * Passkey (WebAuthn) trong WebView: Android WebView tu ban ho tro qua Credential Manager.
     * Can them: assetlinks.json tren ten mien RP (sinh luc build frontend tu ANDROID_CERT_SHA256)
     * va backend chap nhan origin "android:apk-key-hash:..." (cung bien ANDROID_CERT_SHA256).
     */
    private void enablePasskeys() {
        if (getBridge() == null) return;
        WebView webView = getBridge().getWebView();
        if (webView == null || !WebViewFeature.isFeatureSupported(WebViewFeature.WEB_AUTHENTICATION)) return;
        WebSettings settings = webView.getSettings();
        WebSettingsCompat.setWebAuthenticationSupport(settings, WebSettingsCompat.WEB_AUTHENTICATION_SUPPORT_FOR_APP);
    }
}
