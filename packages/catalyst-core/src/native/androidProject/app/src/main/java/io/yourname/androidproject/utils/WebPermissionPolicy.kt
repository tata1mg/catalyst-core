package io.yourname.androidproject.utils

import android.webkit.PermissionRequest

/**
 * Which of the resources a web page asked for (getUserMedia and friends) the WebView may grant.
 *
 * A resource is granted only when the app itself already holds the matching Android permission; the page gets that
 * permission through the bridge first (requestCameraPermission / requestMicrophonePermission). Anything else the page
 * asks for, such as location or protected media, stays denied.
 *
 * The app-wide permission is not enough on its own: the page asking must be the app's own content, otherwise any page
 * the WebView happens to load could record the user once the app holds the microphone. See [isTrustedOrigin].
 */
object WebPermissionPolicy {

    fun grantable(requested: Array<String>?, hasCamera: Boolean, hasMicrophone: Boolean, originTrusted: Boolean): Array<String> {
        if (requested == null || !originTrusted) return emptyArray()
        return requested.filter { resource ->
            when (resource) {
                PermissionRequest.RESOURCE_VIDEO_CAPTURE -> hasCamera
                PermissionRequest.RESOURCE_AUDIO_CAPTURE -> hasMicrophone
                else -> false
            }
        }.toTypedArray()
    }

    /**
     * Whether a page at [origin] may access restricted native capabilities (camera, microphone, speech recognition,
     * plugin bridge): the app's own page ([appUrl]) is always allowed, and explicit origin-prefix rules
     * (`"https://host/*"` or `"http://host:port/*"`) in [allowedUrlRules] are also honored by exact scheme, host
     * and port. Substring, suffix, wildcard-host/port, subpath and bare rules are ignored so lookalike hosts
     * ("https://allowed.example.evil.example") can never pass.
     */
    fun isTrustedOrigin(
        origin: String?,
        appUrl: String?,
        allowedUrlRules: Collection<String> = emptyList()
    ): Boolean {
        val requesting = originOf(origin) ?: return false
        if (originOf(appUrl) == requesting) return true
        return allowedUrlRules.any { allowedOriginFromPrefixRule(it) == requesting }
    }

    /** Splits comma-separated `accessControl.allowedUrls` values into trimmed non-empty rules. */
    fun parseAllowedUrlRules(raw: String?): List<String> =
        raw?.split(",")
            ?.map { it.trim() }
            ?.filter { it.isNotEmpty() }
            ?: emptyList()

    /**
     * Extracts an exact normalized origin from an explicit `accessControl.allowedUrls` prefix rule such as
     * `"https://partner.example.com/*"` or `"http://localhost:8080/*"`. Returns null for substring, suffix,
     * wildcard-host/port, subpath, bare or non-http(s) patterns.
     */
    fun allowedOriginFromPrefixRule(rule: String?): String? {
        val trimmed = rule?.trim().orEmpty()
        if (!trimmed.endsWith("/*")) return null
        val prefix = trimmed.dropLast(1)
        if (prefix.contains("*")) return null
        return try {
            val uri = java.net.URI(prefix)
            if (uri.userInfo != null || uri.rawQuery != null || uri.rawFragment != null || uri.path != "/") {
                return null
            }
            originOf(prefix)
        } catch (e: java.net.URISyntaxException) {
            null
        }
    }

    /** scheme://host:port in lower case with the default port filled in, or null when [url] has no web origin. */
    internal fun originOf(url: String?): String? {
        if (url.isNullOrBlank()) return null
        return try {
            val uri = java.net.URI(url.trim())
            if (uri.userInfo != null) return null
            val scheme = uri.scheme?.lowercase() ?: return null
            if (scheme != "http" && scheme != "https") return null
            val host = uri.host?.lowercase() ?: return null
            if (host.contains("*")) return null
            val port = if (uri.port != -1) uri.port else if (scheme == "https") 443 else 80
            "$scheme://$host:$port"
        } catch (e: java.net.URISyntaxException) {
            null
        }
    }
}
