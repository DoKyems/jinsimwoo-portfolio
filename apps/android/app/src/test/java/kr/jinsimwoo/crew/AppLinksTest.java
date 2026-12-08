package kr.jinsimwoo.crew;

import org.junit.Test;
import static org.junit.Assert.*;

public class AppLinksTest {
    @Test public void onlyStoreHttpsOriginCanUseBridge() {
        assertTrue(AppLinks.isApp(AppLinks.ORIGIN + "/?native=android"));
        assertTrue(AppLinks.isApp(AppLinks.ORIGIN + ":443/reservation/token"));
        assertFalse(AppLinks.isApp("http://" + AppLinks.HOST));
        assertFalse(AppLinks.isApp(AppLinks.ORIGIN + ".evil.test"));
        assertFalse(AppLinks.isApp("https://" + AppLinks.HOST + "@evil.test"));
        assertFalse(AppLinks.isApp("https://user@" + AppLinks.HOST));
        assertFalse(AppLinks.isApp(AppLinks.ORIGIN + ":444/"));
        assertFalse(AppLinks.isApp("javascript:alert(1)"));
        assertFalse(AppLinks.isApp("file:///sdcard/index.html"));
        assertFalse(AppLinks.isApp("intent://app"));
    }
}
