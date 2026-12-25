package io.yourname.androidproject

import android.content.res.AssetManager
import android.net.Uri
import android.util.Log
import android.webkit.MimeTypeMap
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.FilterInputStream
import java.io.IOException
import java.io.InputStream

/**
 * The web app inside a bundled build (WEBVIEW_CONFIG.bundled): answers every
 * request to https://appassets.androidplatform.net from assets/bundled, the way
 * the app's server would, so nothing here touches the network.
 *
 * Google reserves that host for content inside an app. What a game or a form
 * saves belongs to this address, so it must never change (nativeConfig.js
 * BUNDLED_ORIGINS).
 */
class BundledApp(private val assets: AssetManager) {

    /**
     * The answer to a request for one of the app's own files. A page address such
     * as /levels/4 gets index.html, whose router opens the page.
     *
     * @param headers the headers MainActivity sends with a page load; the safe area is read from them
     */
    fun respond(request: WebResourceRequest, headers: Map<String, String>): WebResourceResponse {
        val path = request.url.path.orEmpty().trim('/')
        val isPage = request.isForMainFrame || header(request, "Accept")?.contains("text/html") == true
        val file = if (path.isEmpty() || path == INDEX) null else open(path)
        return when {
            request.method != "GET" && request.method != "HEAD" -> notFound(path)
            file != null -> fileResponse(path, file, header(request, "Range"))
            isPage || path == INDEX -> indexResponse(headers)
            else -> notFound(path)
        }
    }

    private fun open(path: String): InputStream? = try {
        assets.open("$ROOT/$path")
    } catch (e: IOException) {
        null
    }

    private fun indexResponse(headers: Map<String, String>): WebResourceResponse {
        val html = open(INDEX)?.use { it.readBytes().toString(Charsets.UTF_8) } ?: return notFound(INDEX)
        val body = withSafeArea(html, headers).toByteArray(Charsets.UTF_8)
        return WebResourceResponse("text/html", "utf-8", ByteArrayInputStream(body))
    }

    /**
     * Audio and video ask for a range so that they can seek. The WebView skips to
     * the start of the range itself but does not stop at its end, so the stream
     * starts at the first byte of the file and ends with the range.
     */
    private fun fileResponse(path: String, file: InputStream, range: String?): WebResourceResponse {
        val mimeType = mimeTypeOf(path)
        val encoding = if (isText(mimeType)) "utf-8" else null
        val length = file.available()
        val bytes = rangeOf(range, length) ?: return WebResourceResponse(mimeType, encoding, file)
        val headers = mapOf(
            "Accept-Ranges" to "bytes",
            "Content-Range" to "bytes ${bytes.first}-${bytes.last}/$length",
        )
        val body = FirstBytes(file, bytes.last + 1)
        return WebResourceResponse(mimeType, encoding, 206, "Partial Content", headers, body)
    }

    private fun notFound(path: String): WebResourceResponse {
        if (BuildConfig.DEBUG) Log.w(TAG, "Not in the bundled app: /$path")
        return WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0)))
    }

    private fun header(request: WebResourceRequest, name: String): String? =
        request.requestHeaders?.entries?.firstOrNull { it.key.equals(name, ignoreCase = true) }?.value

    companion object {
        private const val TAG = "BundledApp"
        private const val HOST = "appassets.androidplatform.net"
        private const val ROOT = "bundled"
        private const val INDEX = "index.html"

        // Listed because MimeTypeMap differs between Android versions, and a browser
        // refuses a script or a stylesheet that comes with the wrong type.
        private val MIME_TYPES = mapOf(
            "html" to "text/html",
            "js" to "text/javascript",
            "mjs" to "text/javascript",
            "css" to "text/css",
            "json" to "application/json",
            "webmanifest" to "application/manifest+json",
            "wasm" to "application/wasm",
            "svg" to "image/svg+xml",
            "webp" to "image/webp",
            "avif" to "image/avif",
            "woff" to "font/woff",
            "woff2" to "font/woff2",
            "ttf" to "font/ttf",
            "otf" to "font/otf",
            "glb" to "model/gltf-binary",
            "gltf" to "model/gltf+json",
        )

        private val SAFE_AREA = Regex("""window\.__SAFE_AREA_INITIAL__ = \{[^}]*\}""")
        private val RANGE = Regex("""bytes=(\d*)-(\d*)""")

        /** True for an address the bundled app answers itself. */
        fun owns(url: Uri): Boolean = url.scheme == "https" && url.host == HOST

        internal fun mimeTypeOf(path: String): String {
            val extension = path.substringAfterLast('/').substringAfterLast('.', "").lowercase()
            return MIME_TYPES[extension]
                ?: MimeTypeMap.getSingleton()?.getMimeTypeFromExtension(extension)
                ?: "application/octet-stream"
        }

        internal fun isText(mimeType: String): Boolean =
            mimeType.startsWith("text/") || mimeType.endsWith("json") || mimeType.endsWith("xml")

        /** The bytes a Range header (`bytes=0-`, `bytes=0-99`, `bytes=-99`) asks for in a file of `length` bytes. */
        internal fun rangeOf(range: String?, length: Int): LongRange? {
            val (first, last) = RANGE.matchEntire(range ?: return null)?.destructured ?: return null
            val from = first.toLongOrNull()
            val to = last.toLongOrNull()
            val start = from ?: maxOf(0L, length - (to ?: return null))
            val end = if (from == null || to == null) length - 1L else minOf(to, length - 1L)
            return if (start > end) null else start..end
        }

        /** The page with this device's safe area in it, as the server writes it from the same headers. */
        internal fun withSafeArea(html: String, headers: Map<String, String>): String {
            val insets = JSONObject()
            for (side in listOf("Top", "Right", "Bottom", "Left")) {
                insets.put(side.lowercase(), headers["X-Safe-Area-$side"]?.toIntOrNull() ?: 0)
            }
            return SAFE_AREA.replaceFirst(html, Regex.escapeReplacement("window.__SAFE_AREA_INITIAL__ = $insets"))
        }
    }
}

/** The first `left` bytes of a stream. */
internal class FirstBytes(source: InputStream, private var left: Long) : FilterInputStream(source) {
    override fun available(): Int = minOf(super.available().toLong(), left).toInt()

    override fun read(): Int = if (left == 0L) -1 else super.read().also { if (it != -1) left-- }

    override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
        if (left == 0L) return -1
        return super.read(buffer, offset, minOf(length.toLong(), left).toInt()).also { if (it > 0) left -= it }
    }

    override fun skip(count: Long): Long = super.skip(minOf(count, left)).also { left -= it }
}
