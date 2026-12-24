package app.geosyync.preview;

import android.app.Activity;
import android.content.Context;
import android.database.Cursor;
import android.app.DownloadManager;
import android.net.Uri;
import android.os.Environment;
import android.graphics.Insets;
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.WindowInsets;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.JavascriptInterface;
import android.widget.FrameLayout;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.URI;
import java.net.URL;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONException;
import org.json.JSONObject;

public final class PreviewActivity extends Activity {
    private static final String APP_HOST = "appassets.androidplatform.net";
    private static final String STATION_SERVICE_TYPE = "_geosync._tcp.";
    private static final int MAX_RESPONSE_BYTES = 8 * 1024 * 1024;
    private final ExecutorService station_executor = Executors.newFixedThreadPool(2);
    private StationBridge station_bridge;

    @Override
    public void onCreate(Bundle saved_state) {
        super.onCreate(saved_state);
        WebView web_view = new WebView(this);
        FrameLayout viewport = new FrameLayout(this);
        viewport.addView(web_view, new FrameLayout.LayoutParams(
            FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            getWindow().setDecorFitsSystemWindows(false);
            viewport.setOnApplyWindowInsetsListener((view, insets) -> {
                Insets safe_area = insets.getInsets(WindowInsets.Type.systemBars()
                    | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(safe_area.left, safe_area.top, safe_area.right, safe_area.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        web_view.getSettings().setJavaScriptEnabled(true);
        web_view.getSettings().setDomStorageEnabled(true);
        web_view.getSettings().setAllowFileAccess(false);
        web_view.getSettings().setAllowContentAccess(false);
        station_bridge = new StationBridge(web_view);
        web_view.addJavascriptInterface(station_bridge, "GeosyncStationBridge");
        web_view.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !APP_HOST.equals(request.getUrl().getHost());
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                String asset_path = request.getUrl().getPath();
                if (APP_HOST.equals(request.getUrl().getHost())
                        && asset_path != null && !asset_path.contains("..")
                        && (asset_path.equals("/index.html") || asset_path.startsWith("/assets/"))) {
                    String mime_type = "application/octet-stream";
                    if (asset_path.endsWith(".html")) mime_type = "text/html";
                    if (asset_path.endsWith(".js")) mime_type = "text/javascript";
                    if (asset_path.endsWith(".css")) mime_type = "text/css";
                    if (asset_path.endsWith(".png")) mime_type = "image/png";
                    try {
                        return new WebResourceResponse(mime_type, null,
                            getAssets().open(asset_path.substring(1)));
                    } catch (IOException ignored) {
                        // Return the same 404 response as for an unknown route.
                    }
                }
                return new WebResourceResponse("text/plain", "UTF-8", 404,
                    "Not Found", Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
            }
        });
        setContentView(viewport);
        viewport.requestApplyInsets();
        web_view.loadUrl("https://" + APP_HOST + "/index.html");
    }

    @Override
    protected void onDestroy() {
        if (station_bridge != null) station_bridge.stop_discovery(false);
        station_executor.shutdownNow();
        super.onDestroy();
    }

    private final class StationBridge {
        private final WebView web_view;
        private final Handler main_handler = new Handler(Looper.getMainLooper());
        private final ArrayDeque<NsdServiceInfo> resolve_queue = new ArrayDeque<>();
        private final Set<String> queued_services = new HashSet<>();
        private final Set<String> lost_services = new HashSet<>();
        private final List<JSONObject> discovered_stations = new ArrayList<>();
        private NsdManager nsd_manager;
        private WifiManager.MulticastLock multicast_lock;
        private NsdManager.DiscoveryListener discovery_listener;
        private Runnable discovery_timeout;
        private String discovery_request_id;
        private boolean resolving_service;

        StationBridge(WebView web_view) {
            this.web_view = web_view;
            nsd_manager = (NsdManager) getSystemService(Context.NSD_SERVICE);
        }

        @JavascriptInterface
        public void request(String request_id, String base_url, String token,
                String method, String path, String body) {
            if (request_id == null || !request_id.matches("station-[0-9]+")) return;
            station_executor.execute(() -> {
                int status = 0;
                String response_body;
                HttpURLConnection connection = null;
                try {
                    validate_request(base_url, method, path, body);
                    if (token == null || token.trim().isEmpty()) {
                        status = 401;
                        response_body = "{\"detail\":\"unauthorized\"}";
                        send_response(request_id, status, response_body);
                        return;
                    }
                    URL request_url = new URL(base_url + path);
                    connection = (HttpURLConnection) request_url.openConnection();
                    connection.setRequestMethod(method);
                    connection.setConnectTimeout(5000);
                    connection.setReadTimeout(600000);
                    connection.setInstanceFollowRedirects(false);
                    connection.setUseCaches(false);
                    connection.setRequestProperty("Accept", "application/json");
                    connection.setRequestProperty("Authorization", "Bearer " + token.trim());
                    if ("POST".equals(method) || "PATCH".equals(method)) {
                        connection.setDoOutput(true);
                        connection.setRequestProperty("Content-Type", "application/json");
                        if (body != null && !body.isEmpty()) {
                            byte[] request_body = body.getBytes(StandardCharsets.UTF_8);
                            if (request_body.length > 65536) {
                                throw new IOException("Слишком большой запрос к станции.");
                            }
                            connection.setFixedLengthStreamingMode(request_body.length);
                            try (java.io.OutputStream request_stream = connection.getOutputStream()) {
                                request_stream.write(request_body);
                            }
                        }
                    }
                    status = connection.getResponseCode();
                    InputStream response_stream = status >= 400
                        ? connection.getErrorStream() : connection.getInputStream();
                    response_body = response_stream == null ? "" : read_response(response_stream);
                } catch (Exception error) {
                    response_body = error.getMessage() == null
                        ? "Не удалось выполнить запрос к станции." : error.getMessage();
                    if (token != null && !token.isEmpty()) {
                        response_body = response_body.replace(token, "[REDACTED]");
                    }
                } finally {
                    if (connection != null) connection.disconnect();
                }
                final int result_status = status;
                final String result_body = response_body;
                web_view.post(() -> web_view.evaluateJavascript(
                    "window.__geosyncStationResponse && window.__geosyncStationResponse("
                        + JSONObject.quote(request_id) + "," + result_status + ","
                        + JSONObject.quote(result_body) + ");",
                    null));
            });
        }

        @JavascriptInterface
        public void download(String request_id, String base_url, String token, String path) {
            if (request_id == null || !request_id.matches("station-[0-9]+")) return;
            station_executor.execute(() -> {
                try {
                    validate_request(base_url, "GET", path, null);
                    if (token == null || token.trim().isEmpty()) {
                        send_response(request_id, 401, "{\"detail\":\"unauthorized\"}");
                        return;
                    }
                    if (!"/data/export".equals(path)) {
                        throw new IOException("Разрешено скачивание только архива данных станции.");
                    }
                    DownloadManager manager = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
                    if (manager == null) throw new IOException("Android DownloadManager недоступен.");
                    DownloadManager.Request request = new DownloadManager.Request(Uri.parse(base_url + path));
                    request.setTitle("GEOSYNC — архив данных станции");
                    request.setDescription("Скачивание полного архива данных GEOSYNC");
                    request.setMimeType("application/zip");
                    request.setAllowedNetworkTypes(DownloadManager.Request.NETWORK_WIFI);
                    request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                    String archive_name = "geosync-export-" + System.currentTimeMillis() + ".zip";
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, archive_name);
                    } else {
                        request.setDestinationInExternalFilesDir(PreviewActivity.this,
                            Environment.DIRECTORY_DOWNLOADS, archive_name);
                    }
                    request.addRequestHeader("Authorization", "Bearer " + token.trim());
                    long download_id = manager.enqueue(request);
                    send_response(request_id, 200, new JSONObject()
                        .put("message", "Скачивание архива запущено: " + archive_name + ". Файл появится в папке Downloads.")
                        .put("download_id", download_id).toString());
                } catch (Exception error) {
                    String detail = error.getMessage() == null ? "Не удалось начать скачивание." : error.getMessage();
                    if (token != null && !token.isEmpty()) detail = detail.replace(token, "[REDACTED]");
                    send_response(request_id, 400, json_detail(detail));
                }
            });
        }

        @JavascriptInterface
        public void downloadStatus(String request_id, long download_id) {
            if (request_id == null || !request_id.matches("station-[0-9]+") || download_id <= 0) return;
            station_executor.execute(() -> {
                DownloadManager manager = (DownloadManager) getSystemService(DOWNLOAD_SERVICE);
                if (manager == null) {
                    send_response(request_id, 503, "{\"detail\":\"Android DownloadManager недоступен.\"}");
                    return;
                }
                try (Cursor cursor = manager.query(new DownloadManager.Query().setFilterById(download_id))) {
                    if (cursor == null || !cursor.moveToFirst()) {
                        send_response(request_id, 404, "{\"detail\":\"Загрузка не найдена.\"}");
                        return;
                    }
                    int status_index = cursor.getColumnIndex(DownloadManager.COLUMN_STATUS);
                    int reason_index = cursor.getColumnIndex(DownloadManager.COLUMN_REASON);
                    int uri_index = cursor.getColumnIndex(DownloadManager.COLUMN_LOCAL_URI);
                    int status = status_index >= 0 ? cursor.getInt(status_index) : -1;
                    int reason = reason_index >= 0 ? cursor.getInt(reason_index) : 0;
                    String local_uri = uri_index >= 0 ? cursor.getString(uri_index) : "";
                    String state = status == DownloadManager.STATUS_SUCCESSFUL ? "successful"
                        : status == DownloadManager.STATUS_FAILED ? "failed"
                        : status == DownloadManager.STATUS_PAUSED ? "paused"
                        : status == DownloadManager.STATUS_RUNNING ? "running" : "pending";
                    JSONObject result = new JSONObject();
                    result.put("state", state);
                    result.put("reason", reason);
                    result.put("local_uri", local_uri == null ? "" : local_uri);
                    send_response(request_id, 200, result.toString());
                } catch (Exception error) {
                    String detail = error.getMessage() == null
                        ? "Не удалось проверить загрузку." : error.getMessage();
                    send_response(request_id, 500, json_detail(detail));
                }
            });
        }

        @JavascriptInterface
        public void discover(String request_id) {
            if (request_id == null || !request_id.matches("station-[0-9]+")) return;
            web_view.post(() -> start_discovery(request_id));
        }

        private void start_discovery(String request_id) {
            if (nsd_manager == null) {
                send_response(request_id, 503, "{\"detail\":\"Android NSD недоступен.\"}");
                return;
            }
            if (discovery_listener != null) {
                send_response(request_id, 409, "{\"detail\":\"Поиск станций уже выполняется.\"}");
                return;
            }
            discovery_request_id = request_id;
            resolve_queue.clear();
            queued_services.clear();
            lost_services.clear();
            discovered_stations.clear();
            resolving_service = false;
            WifiManager wifi_manager = (WifiManager) getApplicationContext()
                .getSystemService(Context.WIFI_SERVICE);
            if (wifi_manager != null) {
                try {
                    multicast_lock = wifi_manager.createMulticastLock("geosync-station-discovery");
                    multicast_lock.setReferenceCounted(false);
                    multicast_lock.acquire();
                } catch (SecurityException error) {
                    stop_discovery(false);
                    send_response(request_id, 503,
                        "{\"detail\":\"Нет разрешения на mDNS поиск в локальной сети.\"}");
                    return;
                }
            }
            discovery_listener = new NsdManager.DiscoveryListener() {
                @Override
                public void onDiscoveryStarted(String service_type) {
                }

                @Override
                public void onServiceFound(NsdServiceInfo service_info) {
                    if (!request_id.equals(discovery_request_id)
                            || !STATION_SERVICE_TYPE.equals(service_info.getServiceType())) return;
                    String service_name = service_info.getServiceName();
                    lost_services.remove(service_name);
                    if (!queued_services.add(service_name)) return;
                    resolve_queue.addLast(service_info);
                    resolve_next_service(request_id);
                }

                @Override
                public void onServiceLost(NsdServiceInfo service_info) {
                    if (!request_id.equals(discovery_request_id) || service_info == null) return;
                    String lost_name = service_info.getServiceName();
                    lost_services.add(lost_name);
                    queued_services.remove(lost_name);
                    for (int index = discovered_stations.size() - 1; index >= 0; index--) {
                        JSONObject station = discovered_stations.get(index);
                        if (lost_name.equals(station.optString("service_name"))) {
                            discovered_stations.remove(index);
                        }
                    }
                    java.util.Iterator<NsdServiceInfo> iterator = resolve_queue.iterator();
                    while (iterator.hasNext()) {
                        if (lost_name.equals(iterator.next().getServiceName())) iterator.remove();
                    }
                }

                @Override
                public void onDiscoveryStopped(String service_type) {
                }

                @Override
                public void onStartDiscoveryFailed(String service_type, int error_code) {
                    if (!request_id.equals(discovery_request_id)) return;
                    stop_discovery(false);
                    send_response(request_id, 503,
                        "{\"detail\":\"Не удалось начать поиск станций по mDNS.\"}");
                }

                @Override
                public void onStopDiscoveryFailed(String service_type, int error_code) {
                    if (!request_id.equals(discovery_request_id)) return;
                    stop_discovery(false);
                }
            };
            try {
                nsd_manager.discoverServices(STATION_SERVICE_TYPE,
                    NsdManager.PROTOCOL_DNS_SD, discovery_listener);
                discovery_timeout = () -> stop_discovery(true);
                main_handler.postDelayed(discovery_timeout, 5000);
            } catch (IllegalArgumentException | IllegalStateException | SecurityException error) {
                stop_discovery(false);
                send_response(request_id, 503,
                    "{\"detail\":\"Не удалось начать поиск станций по mDNS.\"}");
            }
        }

        private void put_txt_value(JSONObject target, java.util.Map<String, byte[]> attributes, String key) {
            if (attributes == null) return;
            byte[] value = attributes.get(key);
            if (value == null || value.length == 0) return;
            String decoded = new String(value, StandardCharsets.UTF_8).trim();
            if (!decoded.isEmpty()) {
                try { target.put(key, decoded); } catch (org.json.JSONException ignored) { }
            }
        }

        private void resolve_next_service(String request_id) {
            if (!request_id.equals(discovery_request_id) || resolving_service
                    || resolve_queue.isEmpty() || nsd_manager == null) return;
            resolving_service = true;
            NsdServiceInfo service_info = resolve_queue.removeFirst();
            try {
                nsd_manager.resolveService(service_info, new NsdManager.ResolveListener() {
                    @Override
                    public void onResolveFailed(NsdServiceInfo failed_service, int error_code) {
                        if (!request_id.equals(discovery_request_id)) return;
                        resolving_service = false;
                        resolve_next_service(request_id);
                    }

                    @Override
                    public void onServiceResolved(NsdServiceInfo resolved_service) {
                        if (!request_id.equals(discovery_request_id)) return;
                        InetAddress address = resolved_service.getHost();
                        int port = resolved_service.getPort();
                        if (!lost_services.contains(resolved_service.getServiceName())
                                && address instanceof Inet4Address && port > 0 && port <= 65535) {
                            String host = address.getHostAddress();
                            JSONObject station = new JSONObject();
                            try {
                                station.put("service_name", resolved_service.getServiceName());
                                station.put("host", host);
                                station.put("port", port);
                                station.put("base_url", "http://" + host + ":" + port);
                                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                                    java.util.Map<String, byte[]> attributes = resolved_service.getAttributes();
                                    put_txt_value(station, attributes, "station_id");
                                    put_txt_value(station, attributes, "station_name");
                                    put_txt_value(station, attributes, "api_version");
                                }
                                boolean duplicate = false;
                                for (JSONObject existing : discovered_stations) {
                                    if (existing.optString("service_name").equals(resolved_service.getServiceName())) {
                                        duplicate = true;
                                        break;
                                    }
                                }
                                if (!duplicate) discovered_stations.add(station);
                            } catch (org.json.JSONException ignored) {
                                // The fixed primitive fields cannot fail JSON serialization.
                            }
                        }
                        resolving_service = false;
                        resolve_next_service(request_id);
                    }
                });
            } catch (IllegalArgumentException | IllegalStateException error) {
                if (!request_id.equals(discovery_request_id)) return;
                resolving_service = false;
                resolve_next_service(request_id);
            }
        }

        private void stop_discovery(boolean return_results) {
            String request_id = discovery_request_id;
            discovery_request_id = null;
            if (discovery_timeout != null) {
                main_handler.removeCallbacks(discovery_timeout);
                discovery_timeout = null;
            }
            if (discovery_listener != null) {
                try {
                    nsd_manager.stopServiceDiscovery(discovery_listener);
                } catch (IllegalArgumentException | IllegalStateException | SecurityException ignored) {
                    // Discovery may already have stopped after an NSD error.
                }
                discovery_listener = null;
            }
            resolve_queue.clear();
            if (multicast_lock != null) {
                if (multicast_lock.isHeld()) multicast_lock.release();
                multicast_lock = null;
            }
            if (request_id != null && return_results) {
                org.json.JSONArray result = new org.json.JSONArray();
                for (JSONObject station : discovered_stations) result.put(station);
                send_response(request_id, 200, result.toString());
            }
            discovered_stations.clear();
        }

        private void send_response(String request_id, int status, String body) {
            web_view.post(() -> web_view.evaluateJavascript(
                "window.__geosyncStationResponse && window.__geosyncStationResponse("
                    + JSONObject.quote(request_id) + "," + status + ","
                    + JSONObject.quote(body) + ");",
                null));
        }

        private String json_detail(String detail) {
            try {
                return new JSONObject().put("detail", detail).toString();
            } catch (JSONException error) {
                return "{\"detail\":\"Не удалось сформировать ответ.\"}";
            }
        }
    }

    private static String validate_request(String base_url, String method, String path, String body)
            throws Exception {
        if (base_url == null || base_url.length() > 512 || path == null || path.length() > 512) {
            throw new IOException("Адрес станции недопустим.");
        }
        URI uri = new URI(base_url);
        if (!("http".equals(uri.getScheme()) || "https".equals(uri.getScheme()))
                || uri.getHost() == null || uri.getUserInfo() != null
                || uri.getPath() == null || !uri.getPath().endsWith("/api/v1")
                || uri.getQuery() != null || uri.getFragment() != null) {
            throw new IOException("api_base_url должен указывать на API /api/v1 станции.");
        }
        if ("http".equals(uri.getScheme()) && !is_private_address(uri.getHost())) {
            throw new IOException("Незащищённый HTTP разрешён только для станции в локальной сети.");
        }
        String combined_path = uri.getPath() + path;
        int query_index = combined_path.indexOf('?');
        String route_path = query_index < 0 ? combined_path : combined_path.substring(0, query_index);
        int api_prefix = route_path.lastIndexOf("/api/v1");
        if (api_prefix < 0) throw new IOException("Маршрут станции недопустим.");
        String api_route = route_path.substring(api_prefix + "/api/v1".length());
        if (query_index >= 0) api_route += combined_path.substring(query_index);
        boolean allowed_get = "GET".equals(method)
            && ((api_route.endsWith("/face") && is_tps_operation_path(api_route))
                || "/discovery".equals(api_route)
                || "/status".equals(api_route)
                || "/system".equals(api_route)
                || api_route.matches("/data/recent\\?limit=[0-9]+(&kind=((?:[A-Za-z0-9_.-]|%[0-9A-Fa-f]{2})+))?")
                || "/data/export".equals(api_route)
                || "/config/cycles".equals(api_route)
                || "/config/devices".equals(api_route)
                || "/config/points".equals(api_route)
                || "/config/setups".equals(api_route)
                || "/config/station".equals(api_route)
                || "/config/connection".equals(api_route)
                || "/config/wifi".equals(api_route)
                || "/config/schema".equals(api_route)
                || api_route.matches("/config/(devices|points|cycles|setups)/[A-Za-z0-9._~-]{1,128}/references")
                || "/devices/discovered".equals(api_route)
                || "/sensors/drivers".equals(api_route)
                || "/devices/drivers".equals(api_route));
        boolean allowed_write = "POST".equals(method)
            && (is_cycle_run_path(api_route) || is_tps_operation_path(api_route)
                || api_route.matches("/config/reset/(points|cycles|setups|all)")
                || ("/command".equals(api_route) && is_allowed_station_command(body)));
        boolean allowed_delete = "DELETE".equals(method)
            && api_route.matches("/config/(devices|points|cycles|setups)/[A-Za-z0-9._~-]{1,128}");
        boolean allowed_patch = "PATCH".equals(method)
            && (api_route.matches("/config/(station|connection|wifi|setups)")
                || api_route.matches("/config/(devices|points|setups|cycles)/[A-Za-z0-9._~-]{1,128}"));
        if (!allowed_get && !allowed_write && !allowed_patch && !allowed_delete) {
            throw new IOException("Маршрут или метод запроса к станции не разрешён.");
        }
        if (body != null && body.length() > 65536) {
            throw new IOException("Слишком большой запрос к станции.");
        }
        return api_route;
    }


    private static boolean is_allowed_station_command(String body) {
        try {
            JSONObject request = new JSONObject(body == null ? "{}" : body);
            String action = request.optString("action", "");
            JSONObject payload = request.optJSONObject("payload");
            if (payload == null) payload = new JSONObject();
            if ("reset_pending".equals(action)) {
                Object device_id = payload.opt("device_id");
                return request.length() == 2 && payload.length() == 1 && device_id instanceof String
                        && ((String) device_id).matches("[A-Za-z0-9._~-]{1,128}");
            }
            if (action.startsWith("kolida_")) {
                Object sequence = payload.opt("sequence");
                Object device_id = payload.opt("device_id");
                if (request.length() != 2 || !(device_id instanceof String)
                        || !((String) device_id).matches("[A-Za-z0-9._~-]{1,128}")
                        || (!(sequence instanceof Integer) && !(sequence instanceof Long))
                        || ((Number) sequence).longValue() < 1
                        || ((Number) sequence).longValue() > 9007199254740991L) return false;
                if ("kolida_step".equals(action)) {
                    Object step = payload.opt("step_deg");
                    Object direction = payload.opt("direction");
                    return payload.length() == 4 && direction instanceof String
                            && ((String) direction).matches("left|right|up|down")
                            && step instanceof Number && ((Number) step).doubleValue() > 0
                            && ((Number) step).doubleValue() < 360;
                }
                return payload.length() == 2 && ("kolida_atr".equals(action)
                        || "kolida_park".equals(action) || "kolida_distance".equals(action) || "kolida_stop".equals(action));
            }
            if ("status".equals(action) || "system_info".equals(action)
                    || "devices".equals(action) || "cycles".equals(action)
                    || "connection".equals(action) || "queue".equals(action)
                    || "logs".equals(action) || "get_config".equals(action)
                    || "get_config_section".equals(action) || "get_config_schema".equals(action)
                    || "get_config_references".equals(action) || "get_device_config".equals(action)
                    || "recent_data".equals(action)) return true;
            if ("delete_measurements".equals(action) || "clear_logs".equals(action)) {
                return payload.length() == 0;
            }
            if ("add_config_entry".equals(action)) {
                String section = payload.optString("section", "");
                JSONObject entry = payload.optJSONObject("entry");
                return ("points".equals(section) || "cycles".equals(section) || "setups".equals(section))
                    && entry != null && entry.length() > 0;
            }
            if ("delete_config_entry".equals(action)) {
                String section = payload.optString("section", "");
                String itemId = payload.optString("item_id", "");
                return ("devices".equals(section) || "points".equals(section) || "cycles".equals(section) || "setups".equals(section))
                    && itemId.matches("[A-Za-z0-9._~-]{1,128}") && !".".equals(itemId) && !"..".equals(itemId);
            }
            if ("reset_config".equals(action)) {
                String section = payload.optString("section", "");
                return "points".equals(section) || "cycles".equals(section) || "setups".equals(section) || "all".equals(section);
            }
            if ("patch_config".equals(action)) {
                String section = payload.optString("section", "");
                String item_id = payload.optString("item_id", "");
                JSONObject patch = payload.optJSONObject("patch");
                if (patch == null || patch.length() == 0
                        || !is_config_section(section)) return false;
                if ("devices".equals(section) || "points".equals(section) || "cycles".equals(section)) {
                    return item_id.matches("[A-Za-z0-9._~-]{1,128}")
                        && !".".equals(item_id) && !"..".equals(item_id);
                }
                return item_id.isEmpty() || item_id.length() <= 128;
            }
            if ("update_config_section".equals(action)) {
                return is_config_section(payload.optString("section", ""))
                    && (payload.opt("value") instanceof JSONObject || payload.opt("value") instanceof org.json.JSONArray);
            }
            if ("update_device_config".equals(action)) return payload.opt("device") instanceof JSONObject;
            return false;
        } catch (Exception error) {
            return false;
        }
    }

    private static boolean is_config_section(String section) {
        return "station".equals(section) || "connection".equals(section) || "wifi".equals(section)
            || "devices".equals(section) || "points".equals(section) || "setups".equals(section)
            || "cycles".equals(section);
    }

    private static boolean is_tps_operation_path(String path) throws Exception {
        Matcher matcher = Pattern.compile("/tps/((?:[A-Za-z0-9._~-]|%[0-9A-Fa-f]{2})+)/(learn|measure|activate|park|aim|face|reset-pending|cancel-all|check-after-restart|unlock-motion)")
            .matcher(path);
        if (!matcher.matches()) return false;
        String device_id = URLDecoder.decode(matcher.group(1), "UTF-8");
        return !device_id.isEmpty() && !".".equals(device_id) && !"..".equals(device_id)
            && device_id.indexOf('/') < 0 && device_id.indexOf('\\') < 0
            && !device_id.matches(".*[\\x00-\\x1F].*");
    }

    private static boolean is_cycle_run_path(String path) throws Exception {
        Matcher matcher = Pattern.compile("/cycles/((?:[A-Za-z0-9._~-]|%[0-9A-Fa-f]{2})+)/run")
            .matcher(path);
        if (!matcher.matches()) return false;
        String cycle_id = URLDecoder.decode(matcher.group(1), "UTF-8");
        return !cycle_id.isEmpty() && !".".equals(cycle_id) && !"..".equals(cycle_id)
            && cycle_id.indexOf('/') < 0 && cycle_id.indexOf('\\') < 0
            && !cycle_id.matches(".*[\\x00-\\x1F].*");
    }

    private static boolean is_private_address(String hostname) throws IOException {
        try {
            InetAddress[] addresses = InetAddress.getAllByName(hostname);
            if (addresses.length == 0) return false;
            for (InetAddress address : addresses) {
                if (!address.isSiteLocalAddress() && !address.isLoopbackAddress()
                        && !address.isLinkLocalAddress() && !is_unique_local_ipv6(address)) {
                    return false;
                }
            }
            return true;
        } catch (IOException error) {
            throw new IOException("Не удалось определить локальный адрес станции.", error);
        }
    }

    private static boolean is_unique_local_ipv6(InetAddress address) {
        if (!(address instanceof java.net.Inet6Address)) return false;
        byte[] address_bytes = address.getAddress();
        return (address_bytes[0] & 0xFE) == 0xFC;
    }

    private static String read_response(InputStream input) throws IOException {
        try (InputStream response_stream = input;
             ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[4096];
            int total_bytes = 0;
            int bytes_read;
            while ((bytes_read = response_stream.read(buffer)) != -1) {
                total_bytes += bytes_read;
                if (total_bytes > MAX_RESPONSE_BYTES) {
                    throw new IOException("Ответ станции превышает допустимый размер.");
                }
                output.write(buffer, 0, bytes_read);
            }
            return new String(output.toByteArray(), StandardCharsets.UTF_8);
        }
    }
}
