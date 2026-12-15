package ai.aethernet.app

import android.app.Activity
import android.content.ContentValues
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.StatFs
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.util.Base64
import androidx.activity.result.ActivityResult
import androidx.documentfile.provider.DocumentFile
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin

@CapacitorPlugin(name = "AetherSaf")
class AetherSafPlugin : Plugin() {

    private val maxSingleFileBytes = 150L * 1024L * 1024L

    @PluginMethod
    fun pickFiles(call: PluginCall) {
        val multiple = call.getBoolean("multiple", true) ?: true
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multiple)
        }
        startActivityForResult(call, intent, "handleSafPickResult")
    }

    @PluginMethod
    fun pickDirectory(call: PluginCall) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).apply {
            addFlags(
                Intent.FLAG_GRANT_READ_URI_PERMISSION or
                    Intent.FLAG_GRANT_WRITE_URI_PERMISSION or
                    Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
            )
        }
        startActivityForResult(call, intent, "handleSafDirectoryResult")
    }

    @ActivityCallback
    private fun handleSafDirectoryResult(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        if (result.resultCode != Activity.RESULT_OK || result.data?.data == null) {
            val res = JSObject()
            res.put("cancelled", true)
            call.resolve(res)
            return
        }
        val uri = result.data!!.data!!
        try {
            val takeFlags =
                Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            context.contentResolver.takePersistableUriPermission(uri, takeFlags)
        } catch (_: Exception) {
            // Some SAF providers do not support persistable permissions; transient URI still works
        }
        val docDir = DocumentFile.fromTreeUri(context, uri)
        val res = JSObject()
        res.put("cancelled", false)
        res.put("uri", uri.toString())
        res.put("name", docDir?.name ?: uri.lastPathSegment ?: "Selected Folder")
        call.resolve(res)
    }

    @PluginMethod
    fun saveFileToDirectory(call: PluginCall) {
        val treeUriStr = call.getString("treeUri")?.trim()
        val rawFilename = call.getString("filename")?.trim()
        val mimeType = call.getString("mimeType")?.trim() ?: "application/octet-stream"
        val base64Data = call.getString("base64Data")
        val overwrite = call.getBoolean("overwrite", false) ?: false

        if (treeUriStr.isNullOrEmpty() || rawFilename.isNullOrEmpty() || base64Data == null) {
            call.reject("Missing treeUri, filename, or base64Data")
            return
        }

        try {
            val bytes = Base64.decode(base64Data, Base64.DEFAULT)
            val stat = StatFs(Environment.getDataDirectory().path)
            if (stat.availableBytes < bytes.size.toLong() + 1024L * 1024L) {
                call.reject("INSUFFICIENT_STORAGE: Not enough storage space on device.")
                return
            }

            val treeUri = Uri.parse(treeUriStr)
            val dir = DocumentFile.fromTreeUri(context, treeUri)
            if (dir == null || !dir.canWrite()) {
                call.reject("FOLDER_UNWRITABLE: Selected SAF folder cannot be written to.")
                return
            }

            val cleanName = sanitizeName(rawFilename)
            val targetName = if (overwrite) {
                dir.findFile(cleanName)?.delete()
                cleanName
            } else {
                deduplicateSafName(dir, cleanName)
            }

            val created = dir.createFile(mimeType, targetName)
            if (created == null) {
                call.reject("Failed to create file in selected directory.")
                return
            }

            context.contentResolver.openOutputStream(created.uri)?.use { out ->
                out.write(bytes)
                out.flush()
            } ?: run {
                call.reject("Failed to open output stream for destination file.")
                return
            }

            val res = JSObject()
            res.put("saved", true)
            res.put("uri", created.uri.toString())
            res.put("filename", created.name ?: targetName)
            res.put("sizeBytes", bytes.size)
            call.resolve(res)
        } catch (e: Exception) {
            call.reject("Failed to save file via SAF: ${e.message}", e)
        }
    }

    @PluginMethod
    fun saveToDownloads(call: PluginCall) {
        val rawFilename = call.getString("filename")?.trim()
        val mimeType = call.getString("mimeType")?.trim() ?: "application/octet-stream"
        val base64Data = call.getString("base64Data")

        if (rawFilename.isNullOrEmpty() || base64Data == null) {
            call.reject("Missing filename or base64Data")
            return
        }

        try {
            val bytes = Base64.decode(base64Data, Base64.DEFAULT)
            val stat = StatFs(Environment.getDataDirectory().path)
            if (stat.availableBytes < bytes.size.toLong() + 1024L * 1024L) {
                call.reject("INSUFFICIENT_STORAGE: Not enough storage space on device.")
                return
            }

            val cleanName = sanitizeName(rawFilename)

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val values = ContentValues().apply {
                    put(MediaStore.Downloads.DISPLAY_NAME, cleanName)
                    put(MediaStore.Downloads.MIME_TYPE, mimeType)
                    put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/AetherNet")
                    put(MediaStore.Downloads.IS_PENDING, 1)
                }
                val resolver = context.contentResolver
                val itemUri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                    ?: run {
                        call.reject("Failed to create entry in Android Downloads.")
                        return
                    }

                try {
                    resolver.openOutputStream(itemUri)?.use { out ->
                        out.write(bytes)
                        out.flush()
                    } ?: throw IllegalStateException("Cannot open Downloads output stream")

                    values.clear()
                    values.put(MediaStore.Downloads.IS_PENDING, 0)
                    resolver.update(itemUri, values, null, null)

                    var actualName = cleanName
                    resolver.query(itemUri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                        if (c.moveToFirst()) {
                            val idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                            if (idx >= 0) actualName = c.getString(idx) ?: cleanName
                        }
                    }

                    val res = JSObject()
                    res.put("saved", true)
                    res.put("uri", itemUri.toString())
                    res.put("filename", actualName)
                    res.put("location", "Downloads/AetherNet/$actualName")
                    res.put("sizeBytes", bytes.size)
                    call.resolve(res)
                } catch (writeErr: Exception) {
                    resolver.delete(itemUri, null, null)
                    throw writeErr
                }
            } else {
                // On Android < 10, prompt standard SAF Create Document picker instead of requiring broad legacy storage permissions
                pendingCreateData = bytes
                val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = mimeType
                    putExtra(Intent.EXTRA_TITLE, cleanName)
                }
                startActivityForResult(call, intent, "handleSafCreateDocumentResult")
            }
        } catch (e: Exception) {
            call.reject("Failed to save to Downloads: ${e.message}", e)
        }
    }

    @ActivityCallback
    private fun handleSafCreateDocumentResult(call: PluginCall?, result: ActivityResult) {
        val bytes = pendingCreateData
        pendingCreateData = null
        if (call == null) return
        if (result.resultCode != Activity.RESULT_OK || result.data?.data == null || bytes == null) {
            val res = JSObject()
            res.put("saved", false)
            res.put("cancelled", true)
            call.resolve(res)
            return
        }
        val uri = result.data!!.data!!
        try {
            context.contentResolver.openOutputStream(uri)?.use { out ->
                out.write(bytes)
                out.flush()
            }
            val res = JSObject()
            res.put("saved", true)
            res.put("uri", uri.toString())
            res.put("location", uri.toString())
            res.put("sizeBytes", bytes.size)
            call.resolve(res)
        } catch (e: Exception) {
            call.reject("Failed writing SAF document: ${e.message}", e)
        }
    }

    @PluginMethod
    fun getStorageInfo(call: PluginCall) {
        val stat = StatFs(Environment.getDataDirectory().path)
        val res = JSObject()
        res.put("availableBytes", stat.availableBytes)
        res.put("totalBytes", stat.totalBytes)
        call.resolve(res)
    }

    @ActivityCallback
    private fun handleSafPickResult(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        if (result.resultCode != Activity.RESULT_OK || result.data == null) {
            val empty = JSObject()
            empty.put("files", JSArray())
            call.resolve(empty)
            return
        }

        val data = result.data!!
        val uris = mutableListOf<Uri>()
        data.clipData?.let { clip ->
            for (i in 0 until clip.itemCount) {
                uris.add(clip.getItemAt(i).uri)
            }
        } ?: data.data?.let { singleUri ->
            uris.add(singleUri)
        }

        val filesArray = JSArray()
        for (uri in uris) {
            try {
                val readResult = readUriMetadataAndBytes(uri)
                if (readResult != null) {
                    filesArray.put(readResult)
                }
            } catch (_: Exception) {
                // Skip unreadable URI cleanly
            }
        }

        val response = JSObject()
        response.put("files", filesArray)
        call.resolve(response)
    }

    private fun readUriMetadataAndBytes(uri: Uri): JSObject? {
        val resolver = context.contentResolver
        var fileName = "imported_file"
        var sizeBytes = 0L

        resolver.query(uri, null, null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) {
                val nameIndex = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                val sizeIndex = cursor.getColumnIndex(OpenableColumns.SIZE)
                if (nameIndex >= 0) fileName = cursor.getString(nameIndex) ?: fileName
                if (sizeIndex >= 0) sizeBytes = cursor.getLong(sizeIndex)
            }
        }

        if (sizeBytes > maxSingleFileBytes) {
            return null
        }

        val mimeType = resolver.getType(uri) ?: "application/octet-stream"
        val bytes = resolver.openInputStream(uri)?.use { input ->
            input.readBytes()
        } ?: return null

        if (bytes.size.toLong() > maxSingleFileBytes) {
            return null
        }

        val obj = JSObject()
        obj.put("name", fileName)
        obj.put("mimeType", mimeType)
        obj.put("sizeBytes", bytes.size)
        obj.put("base64Data", Base64.encodeToString(bytes, Base64.NO_WRAP))
        return obj
    }

    private fun sanitizeName(raw: String): String {
        return raw.replace(Regex("[\\\\/:*?\"<>|\\x00-\\x1F]"), "_").ifBlank { "download.bin" }
    }

    private fun deduplicateSafName(dir: DocumentFile, name: String): String {
        if (dir.findFile(name) == null) return name
        val dot = name.lastIndexOf('.')
        val stem = if (dot > 0) name.substring(0, dot) else name
        val ext = if (dot > 0) name.substring(dot) else ""
        for (i in 1..99) {
            val candidate = "$stem ($i)$ext"
            if (dir.findFile(candidate) == null) return candidate
        }
        return "${stem}_${System.currentTimeMillis()}$ext"
    }

    companion object {
        private var pendingCreateData: ByteArray? = null
    }
}
