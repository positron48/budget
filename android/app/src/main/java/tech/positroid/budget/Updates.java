package tech.positroid.budget;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.provider.Settings;
import androidx.core.content.FileProvider;

import java.io.*;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.concurrent.*;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONArray;
import org.json.JSONObject;

final class Updates {
    private static final String REPO = "positron48/budget";
    private static final String API = "https://api.github.com/repos/" + REPO + "/releases?per_page=100";
    private final MainActivity owner;
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private volatile Release pending;

    Updates(MainActivity owner) { this.owner = owner; }
    void close() { worker.shutdownNow(); }

    private static class Release {
        String version, url, digest;
        int code;
    }

    private static void fetch(String url, OutputStream dest, int limit) throws IOException {
        HttpsURLConnection http = (HttpsURLConnection) new URL(url).openConnection();
        http.setConnectTimeout(12000);
        http.setReadTimeout(20000);
        http.setRequestProperty("User-Agent", "Budget-Android");
        try (InputStream input = http.getInputStream()) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = input.read(buf)) != -1) {
                if ((limit -= n) < 0) throw new IOException("Oversized download");
                dest.write(buf, 0, n);
            }
        } finally {
            http.disconnect();
        }
    }

    // Web and server releases in the same repository are unrelated to the Android version.
    void check() {
        worker.execute(() -> {
            try {
                ByteArrayOutputStream data = new ByteArrayOutputStream();
                fetch(API, data, 4_000_000);
                JSONArray feed = new JSONArray(data.toString("UTF-8"));
                Release latest = null;
                for (int i = 0; i < feed.length(); ++i) {
                    JSONObject item = feed.getJSONObject(i);
                    String tag = item.getString("tag_name");
                    if (item.optBoolean("draft") || item.optBoolean("prerelease") ||
                            !tag.matches("android-v[1-9]\\d?\\.(0|[1-9]\\d{0,2})\\.(0|[1-9]\\d{0,2})")) continue;
                    String version = tag.substring("android-v".length());
                    String[] parts = version.split("\\.");
                    int code = Integer.parseInt(parts[0]) * 1000000 + Integer.parseInt(parts[1]) * 1000
                            + Integer.parseInt(parts[2]);
                    if (code <= BuildConfig.VERSION_CODE || (latest != null && latest.code >= code)) continue;
                    JSONArray assets = item.getJSONArray("assets");
                    String name = "budget-" + version + ".apk";
                    String url = "https://github.com/" + REPO + "/releases/download/" + tag + "/" + name;
                    for (int j = 0; j < assets.length(); ++j) {
                        JSONObject asset = assets.getJSONObject(j);
                        String digest = asset.optString("digest");
                        if (!url.equals(asset.optString("browser_download_url")) ||
                                !digest.matches("sha256:[a-f0-9]{64}")) continue;
                        latest = new Release();
                        latest.version = version;
                        latest.code = code;
                        latest.digest = digest.substring(7);
                        latest.url = url;
                    }
                }
                pending = latest;
                owner.send("updateStatus", latest == null ? "current" : latest.version);
            } catch (Exception e) {
                owner.send("updateStatus", "failed");
            }
        });
    }

    void install() {
        Release release = pending;
        if (release == null) return;
        try {
            if (!owner.getPackageManager().canRequestPackageInstalls()) {
                owner.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + owner.getPackageName())));
                owner.send("updateStatus", "permission");
                return;
            }
        } catch (Exception e) {
            owner.send("updateStatus", "failed");
            return;
        }
        worker.execute(() -> {
            try {
                File dir = new File(owner.getCacheDir(), "updates");
                if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException();
                File file = new File(dir, "budget.apk");
                MessageDigest hash = MessageDigest.getInstance("SHA-256");
                try (OutputStream out = new java.security.DigestOutputStream(new FileOutputStream(file), hash)) {
                    fetch(release.url, out, 64_000_000);
                }
                StringBuilder hex = new StringBuilder();
                for (byte b : hash.digest()) hex.append(String.format("%02x", b));
                if (!release.digest.contentEquals(hex)) throw new IOException("Checksum");
                PackageManager pm = owner.getPackageManager();
                PackageInfo installed = pm.getPackageInfo(owner.getPackageName(), PackageManager.GET_SIGNING_CERTIFICATES);
                PackageInfo apk = pm.getPackageArchiveInfo(file.getPath(), PackageManager.GET_SIGNING_CERTIFICATES);
                if (apk == null || !installed.packageName.equals(apk.packageName) ||
                        apk.getLongVersionCode() != release.code ||
                        !Arrays.equals(installed.signingInfo.getApkContentsSigners(),
                                apk.signingInfo.getApkContentsSigners())) throw new IOException("Invalid package");
                Uri uri = FileProvider.getUriForFile(owner, owner.getPackageName() + ".updates", file);
                owner.runOnUiThread(() -> {
                    if (owner.isDestroyed()) return;
                    try {
                        owner.startActivity(new Intent(Intent.ACTION_VIEW)
                                .setDataAndType(uri, "application/vnd.android.package-archive")
                                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
                        owner.send("updateStatus", release.version);
                    } catch (Exception e) { owner.send("updateStatus", "failed"); }
                });
            } catch (Exception e) {
                owner.send("updateStatus", "failed");
            }
        });
    }
}
