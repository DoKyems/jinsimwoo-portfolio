package kr.jinsimwoo.crew;

import java.net.URI;

public final class AppLinks {
    public static final String ORIGIN = "https://crew.example.invalid";
    public static final String HOST = "crew.example.invalid";
    public static boolean isApp(String url) {
        try {
            URI uri = URI.create(url);
            return "https".equalsIgnoreCase(uri.getScheme()) && HOST.equalsIgnoreCase(uri.getHost())
                && uri.getRawUserInfo() == null && (uri.getPort() == -1 || uri.getPort() == 443);
        } catch (Exception ignored) { return false; }
    }
    private AppLinks() {}
}
