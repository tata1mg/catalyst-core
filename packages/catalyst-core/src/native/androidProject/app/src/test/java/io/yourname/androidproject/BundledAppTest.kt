package io.yourname.androidproject

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class BundledAppTest {

    @Test
    fun `scripts, styles and wasm get the type a browser insists on`() {
        assertEquals("text/javascript", BundledApp.mimeTypeOf("assets/client/assets/main-Ab12.js"))
        assertEquals("text/css", BundledApp.mimeTypeOf("assets/client/assets/css/app-Ab12.CSS"))
        assertEquals("application/wasm", BundledApp.mimeTypeOf("engine.wasm"))
        assertEquals("application/octet-stream", BundledApp.mimeTypeOf("v1.2/levels"))
        assertTrue(BundledApp.isText("image/svg+xml"))
        assertFalse(BundledApp.isText("font/woff2"))
    }

    @Test
    fun `a range request gets the bytes it asks for`() {
        assertEquals(0L..99L, BundledApp.rangeOf("bytes=0-", 100))
        assertEquals(10L..19L, BundledApp.rangeOf("bytes=10-19", 100))
        assertEquals(90L..99L, BundledApp.rangeOf("bytes=90-500", 100))
        assertEquals(95L..99L, BundledApp.rangeOf("bytes=-5", 100))
        assertNull(BundledApp.rangeOf("bytes=100-", 100))
        assertNull(BundledApp.rangeOf("bytes=-", 100))
        assertNull(BundledApp.rangeOf(null, 100))
    }

    @Test
    fun `a stream cut at the end of the range still starts at the first byte`() {
        val file = ByteArray(100) { it.toByte() }
        val cut = FirstBytes(file.inputStream(), 20)
        assertEquals(20, cut.available())
        assertEquals(10, cut.skip(10))
        assertEquals((10..19).toList(), cut.readBytes().map { it.toInt() })
        assertEquals(-1, cut.read())
    }

    @Test
    fun `the page starts with this device's safe area`() {
        val page = """<script>window.__SAFE_AREA_INITIAL__ = {"top":0,"right":0,"bottom":0,"left":0}; window.x = {}</script>"""
        val html = BundledApp.withSafeArea(page, mapOf("X-Safe-Area-Top" to "44", "X-Safe-Area-Bottom" to "24"))
        val insets = JSONObject(html.substringAfter("__SAFE_AREA_INITIAL__ = ").substringBefore(";"))
        assertEquals(44, insets.getInt("top"))
        assertEquals(24, insets.getInt("bottom"))
        assertEquals(0, insets.getInt("left"))
        assertTrue(html.endsWith("; window.x = {}</script>"))
    }
}
