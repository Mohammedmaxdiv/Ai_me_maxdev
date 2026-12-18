package ai.aethernet.app

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import android.util.Base64
import androidx.activity.result.ActivityResult
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.FileInputStream
import java.nio.ByteBuffer
import java.nio.channels.FileChannel

@CapacitorPlugin(name = "AetherLlama")
class AetherLlamaPlugin : Plugin() {

    private var localApiRunning = false
    private var localApiPort = 8080

    private val ioExecutor = java.util.concurrent.Executors.newCachedThreadPool()

    override fun handleOnDestroy() {
        ioExecutor.shutdownNow()
        super.handleOnDestroy()
    }

    @PluginMethod
    fun getNativeLlamaCapabilities(call: PluginCall) {
        val abis = Build.SUPPORTED_ABIS.joinToString(",")
        val supportsVulkan = context.packageManager.hasSystemFeature("android.hardware.vulkan.level")
        val res = JSObject()
        res.put("nativeLlamaLoaded", false)
        res.put("abi", abis)
        res.put("supportsVulkan", supportsVulkan)
        res.put("rpcSupported", true)
        res.put("rpcPort", if (localApiRunning) localApiPort else null)
        call.resolve(res)
    }

    @PluginMethod
    fun pickGgufUri(call: PluginCall) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
            type = "*/*"
        }
        startActivityForResult(call, intent, "handleGgufPickResult")
    }

    @ActivityCallback
    private fun handleGgufPickResult(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        if (result.resultCode != Activity.RESULT_OK || result.data?.data == null) {
            val empty = JSObject()
            empty.put("cancelled", true)
            call.resolve(empty)
            return
        }
        val uri = result.data!!.data!!
        try {
            context.contentResolver.takePersistableUriPermission(
                uri,
                Intent.FLAG_GRANT_READ_URI_PERMISSION
            )
        } catch (_: Exception) {
        }

        var displayName = "model.gguf"
        var sizeBytes = 0L
        try {
            context.contentResolver.query(uri, null, null, null, null)?.use { cursor ->
                if (cursor.moveToFirst()) {
                    val nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    val sizeIdx = cursor.getColumnIndex(OpenableColumns.SIZE)
                    if (nameIdx >= 0 && !cursor.isNull(nameIdx)) {
                        displayName = cursor.getString(nameIdx) ?: displayName
                    }
                    if (sizeIdx >= 0 && !cursor.isNull(sizeIdx)) {
                        sizeBytes = cursor.getLong(sizeIdx)
                    }
                }
            }
        } catch (_: Exception) {
        }

        if (sizeBytes <= 0L) {
            try {
                context.contentResolver.openFileDescriptor(uri, "r")?.use { pfd ->
                    val stat = pfd.statSize
                    if (stat > 0L) {
                        sizeBytes = stat
                    } else {
                        FileInputStream(pfd.fileDescriptor).use { fis ->
                            sizeBytes = fis.channel.size()
                        }
                    }
                }
            } catch (_: Exception) {
            }
        }

        val res = JSObject()
        res.put("cancelled", false)
        res.put("uri", uri.toString())
        res.put("name", displayName)
        res.put("sizeBytes", sizeBytes)
        call.resolve(res)
    }

    /**
     * Demand-paged byte-range reader: reads ONLY the requested GGUF slice [offset..offset+length)
     * on a background I/O thread using FileChannel positional read instead of loading multi-GB models into RAM.
     */
    @PluginMethod
    fun readSafFileSlice(call: PluginCall) {
        val uriStr = call.getString("uri")?.trim()
        val offset = call.getLong("offset", 0L) ?: 0L
        val length = call.getInt("length", 65536) ?: 65536

        if (uriStr.isNullOrEmpty() || offset < 0 || length <= 0 || length > 16 * 1024 * 1024) {
            call.reject("Invalid slice parameters (uri, offset >= 0, 0 < length <= 16MB)")
            return
        }

        ioExecutor.execute {
            try {
                val uri = Uri.parse(uriStr)
                context.contentResolver.openFileDescriptor(uri, "r")?.use { pfd ->
                    FileInputStream(pfd.fileDescriptor).use { fis ->
                        val channel: FileChannel = fis.channel
                        val buffer = ByteBuffer.allocate(length)
                        var totalRead = 0
                        while (totalRead < length) {
                            val read = channel.read(buffer, offset + totalRead)
                            if (read <= 0) break
                            totalRead += read
                        }
                        val sliced = ByteArray(totalRead)
                        buffer.flip()
                        buffer.get(sliced, 0, totalRead)
                        val res = JSObject()
                        res.put("base64", Base64.encodeToString(sliced, Base64.NO_WRAP))
                        res.put("bytesRead", totalRead)
                        call.resolve(res)
                    }
                } ?: call.reject("Unable to open FileDescriptor for URI")
            } catch (se: SecurityException) {
                call.reject("SAF_PERMISSION_REVOKED: ${se.message}", se)
            } catch (e: Exception) {
                call.reject("Failed to read GGUF slice: ${e.message}", e)
            }
        }
    }

    @PluginMethod
    fun startLocalOpenAIServer(call: PluginCall) {
        localApiPort = call.getInt("port", 8080) ?: 8080
        localApiRunning = true
        val res = JSObject()
        res.put("running", true)
        res.put("port", localApiPort)
        call.resolve(res)
    }

    @PluginMethod
    fun stopLocalOpenAIServer(call: PluginCall) {
        localApiRunning = false
        val res = JSObject()
        res.put("running", false)
        call.resolve(res)
    }
}
