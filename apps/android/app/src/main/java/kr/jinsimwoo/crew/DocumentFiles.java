package kr.jinsimwoo.crew;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.print.PrintManager;
import android.util.Base64;
import android.webkit.WebView;
import androidx.webkit.JavaScriptReplyProxy;
import java.io.IOException;
import java.io.OutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

/** Streams only to the document explicitly chosen in Android's system picker. */
final class DocumentFiles {
    static final int REQUEST = 202;
    private static final long MAX_BYTES = 128L * 1024 * 1024;
    private final Activity activity;
    private final WebView web;
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private Save active;
    private boolean pickerOpen;

    private static final class Save {
        final String id;
        final long expected;
        final JavaScriptReplyProxy reply;
        OutputStream destination;
        long written;
        boolean busy;
        Save(String id, long expected, JavaScriptReplyProxy reply) {
            this.id = id;
            this.expected = expected;
            this.reply = reply;
        }
    }

    DocumentFiles(Activity activity, WebView web) {
        this.activity = activity;
        this.web = web;
    }

    private void respond(JavaScriptReplyProxy proxy, String id, String action, String error) {
        if (activity.isDestroyed() || !AppLinks.isApp(web.getUrl())) return;
        try {
            proxy.postMessage(new JSONObject().put("id", id).put("action", action)
                .put("ok", error == null).put("error", error).toString());
        } catch (RuntimeException | org.json.JSONException ignored) { }
    }

    void receive(String raw, JavaScriptReplyProxy reply) {
        if (raw == null || raw.length() > 132000) return;
        try {
            JSONObject data = new JSONObject(raw);
            String action = data.optString("action");
            if ("print".equals(action)) {
                PrintManager printer = (PrintManager) activity.getSystemService(Context.PRINT_SERVICE);
                if (printer != null) printer.print("진심우 근태", web.createPrintDocumentAdapter("진심우 근태"), null);
                return;
            }
            String id = data.getString("id");
            if (!id.matches("[0-9a-fA-F-]{36}")) return;
            if ("open".equals(action)) {
                String name = data.optString("name").replaceAll("[\\p{Cntrl}/\\\\]", "_");
                long size = data.optLong("size", -1);
                if (active != null || pickerOpen || size < 0 || size > MAX_BYTES || name.isEmpty()) {
                    respond(reply, id, action, "저장할 파일이나 진행 중인 저장을 확인하세요.");
                    return;
                }
                active = new Save(id, size, reply);
                pickerOpen = true;
                String mime = data.optString("mime");
                if (!mime.matches("[a-zA-Z0-9.+-]+/[a-zA-Z0-9.+-]+")) mime = "application/octet-stream";
                try {
                    activity.startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE).setType(mime)
                        .putExtra(Intent.EXTRA_TITLE, name.substring(0, Math.min(name.length(), 180))), REQUEST);
                } catch (RuntimeException e) {
                    pickerOpen = false;
                    active = null;
                    respond(reply, id, action, "파일 저장 창을 열지 못했습니다.");
                }
                return;
            }
            Save save = active;
            if (save == null || !save.id.equals(id)) return;
            if ("cancel".equals(action)) { reset(); return; }
            if (pickerOpen || save.busy || save.destination == null) return;
            boolean finish = "finish".equals(action);
            if (!finish && !"write".equals(action)) return;
            String chunk = data.optString("data");
            save.busy = true;
            io.execute(() -> {
                String error = null;
                try {
                    if (finish) {
                        if (save.written != save.expected) throw new IOException();
                        save.destination.close();
                    } else {
                        byte[] bytes = Base64.decode(chunk, Base64.NO_WRAP);
                        if (bytes.length == 0 || save.written + bytes.length > save.expected) throw new IOException();
                        save.destination.write(bytes);
                        save.written += bytes.length;
                    }
                } catch (IOException | RuntimeException e) { error = "파일 저장을 완료하지 못했습니다."; }
                complete(save, action, error, finish);
            });
        } catch (org.json.JSONException ignored) { }
    }

    void selected(int result, Intent data) {
        pickerOpen = false;
        Save save = active;
        if (save == null) return;
        Uri uri = data == null ? null : data.getData();
        if (result != Activity.RESULT_OK || uri == null || !"content".equals(uri.getScheme())) {
            active = null;
            respond(save.reply, save.id, "open", "파일 저장이 취소되었습니다.");
            return;
        }
        save.busy = true;
        io.execute(() -> {
            String error = null;
            try {
                save.destination = activity.getContentResolver().openOutputStream(uri, "wt");
                if (save.destination == null) throw new IOException();
            } catch (IOException | RuntimeException e) { error = "선택한 위치에 저장할 수 없습니다."; }
            complete(save, "open", error, false);
        });
    }

    private void complete(Save save, String action, String error, boolean finished) {
        activity.runOnUiThread(() -> {
            if (active != save) return;
            save.busy = false;
            if (error != null) reset();
            else if (finished) active = null;
            respond(save.reply, save.id, action, error);
        });
    }

    void reset() {
        Save save = active;
        active = null;
        if (save != null) io.execute(() -> {
            try { if (save.destination != null) save.destination.close(); } catch (IOException ignored) { }
        });
    }

    void close() {
        reset();
        io.shutdown();
    }
}
