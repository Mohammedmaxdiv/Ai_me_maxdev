package ai.aethernet.app

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean

@CapacitorPlugin(
    name = "AetherVoice",
    permissions = [
        Permission(strings = [Manifest.permission.RECORD_AUDIO], alias = "microphone")
    ]
)
class AetherVoicePlugin : Plugin() {

    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var recognizer: SpeechRecognizer? = null
    private var activeSpeakCall: PluginCall? = null
    private var activeListenCall: PluginCall? = null

    override fun load() {
        super.load()
        tts = TextToSpeech(context) { status ->
            ttsReady = status == TextToSpeech.SUCCESS
        }
    }

    override fun handleOnDestroy() {
        activeSpeakCall?.let {
            val res = JSObject()
            res.put("spoken", false)
            it.resolve(res)
        }
        activeSpeakCall = null
        activeListenCall?.let {
            val res = JSObject()
            res.put("text", "")
            it.resolve(res)
        }
        activeListenCall = null
        tts?.stop()
        tts?.shutdown()
        recognizer?.destroy()
        super.handleOnDestroy()
    }

    @PluginMethod
    fun speak(call: PluginCall) {
        val text = call.getString("text")?.trim() ?: ""
        val langTag = call.getString("language") ?: "ar-SA"
        val rate = call.getFloat("rate", 1.0f) ?: 1.0f

        activeSpeakCall?.let { prev ->
            val prevRes = JSObject()
            prevRes.put("spoken", false)
            prev.resolve(prevRes)
        }
        activeSpeakCall = null

        if (text.isEmpty() || !ttsReady || tts == null) {
            val res = JSObject()
            res.put("spoken", false)
            call.resolve(res)
            return
        }

        val locale = Locale.forLanguageTag(langTag)
        tts?.language = locale
        tts?.setSpeechRate(rate.coerceIn(0.5f, 2.0f))

        val utteranceId = "aether_tts_${System.currentTimeMillis()}"
        val settled = AtomicBoolean(false)
        activeSpeakCall = call

        fun finishSpeak(spoken: Boolean) {
            if (settled.compareAndSet(false, true)) {
                if (activeSpeakCall === call) activeSpeakCall = null
                val res = JSObject()
                res.put("spoken", spoken)
                call.resolve(res)
            }
        }

        tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(id: String?) {}
            override fun onDone(id: String?) {
                if (id == utteranceId) finishSpeak(true)
            }
            @Deprecated("Deprecated in Java")
            override fun onError(id: String?) {
                if (id == utteranceId) finishSpeak(false)
            }
        })

        val status = tts?.speak(text, TextToSpeech.QUEUE_FLUSH, null, utteranceId) ?: TextToSpeech.ERROR
        if (status == TextToSpeech.ERROR) {
            finishSpeak(false)
        }
    }

    @PluginMethod
    fun stopSpeaking(call: PluginCall) {
        tts?.stop()
        activeSpeakCall?.let { prev ->
            val prevRes = JSObject()
            prevRes.put("spoken", false)
            prev.resolve(prevRes)
        }
        activeSpeakCall = null
        val res = JSObject()
        res.put("stopped", true)
        call.resolve(res)
    }

    @PluginMethod
    fun listenOnce(call: PluginCall) {
        if (getPermissionState("microphone") != PermissionState.GRANTED &&
            context.checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED
        ) {
            requestPermissionForAlias("microphone", call, "handleMicPermissionResult")
            return
        }
        startListeningInternal(call)
    }

    @PermissionCallback
    private fun handleMicPermissionResult(call: PluginCall) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) {
            startListeningInternal(call)
        } else {
            call.reject("RECORD_AUDIO permission denied")
        }
    }

    private fun startListeningInternal(call: PluginCall) {
        val langTag = call.getString("language") ?: "ar-SA"
        activity.runOnUiThread {
            activeListenCall?.let { prev ->
                val prevRes = JSObject()
                prevRes.put("text", "")
                prev.resolve(prevRes)
            }
            activeListenCall = null

            if (!SpeechRecognizer.isRecognitionAvailable(context)) {
                call.reject("Speech recognition service unavailable on this device")
                return@runOnUiThread
            }

            val settled = AtomicBoolean(false)
            activeListenCall = call

            fun finishListen(text: String, errorCode: Int? = null) {
                if (settled.compareAndSet(false, true)) {
                    if (activeListenCall === call) activeListenCall = null
                    val res = JSObject()
                    res.put("text", text)
                    if (errorCode != null) res.put("errorCode", errorCode)
                    call.resolve(res)
                }
            }

            recognizer?.destroy()
            recognizer = SpeechRecognizer.createSpeechRecognizer(context)
            recognizer?.setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) {}
                override fun onBeginningOfSpeech() {}
                override fun onRmsChanged(rmsdB: Float) {}
                override fun onBufferReceived(buffer: ByteArray?) {}
                override fun onEndOfSpeech() {}
                override fun onPartialResults(partialResults: Bundle?) {}
                override fun onEvent(eventType: Int, params: Bundle?) {}

                override fun onError(error: Int) {
                    finishListen("", error)
                }

                override fun onResults(results: Bundle?) {
                    val list = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                    finishListen(list?.firstOrNull() ?: "")
                }
            })

            val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, langTag)
                putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
            }
            try {
                recognizer?.startListening(intent)
            } catch (e: Exception) {
                if (settled.compareAndSet(false, true)) {
                    if (activeListenCall === call) activeListenCall = null
                    call.reject(e.message ?: "Failed to start speech recognizer")
                }
            }
        }
    }
}
