package ai.aethernet.app

import android.os.Bundle
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(AetherSecureStoragePlugin::class.java)
        registerPlugin(AetherSafPlugin::class.java)
        registerPlugin(AetherDeviceTelemetryPlugin::class.java)
        registerPlugin(AetherLanClusterPlugin::class.java)
        registerPlugin(AetherLlamaPlugin::class.java)
        registerPlugin(AetherVoicePlugin::class.java)
        super.onCreate(savedInstanceState)
    }
}
