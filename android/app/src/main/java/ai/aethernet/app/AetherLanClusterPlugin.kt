package ai.aethernet.app

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicBoolean

@CapacitorPlugin(name = "AetherLanCluster")
class AetherLanClusterPlugin : Plugin() {

    private var nsdManager: NsdManager? = null
    private var registrationListener: NsdManager.RegistrationListener? = null
    private var discoveryListener: NsdManager.DiscoveryListener? = null
    private val discoveredServices = ConcurrentHashMap<String, JSObject>()

    private fun ensureNsd(): NsdManager? {
        if (nsdManager == null) {
            nsdManager = context.getSystemService(Context.NSD_SERVICE) as? NsdManager
        }
        return nsdManager
    }

    override fun handleOnDestroy() {
        ensureNsd()?.let { stopNsdInternal(it) }
        super.handleOnDestroy()
    }

    @PluginMethod
    fun startNsdService(call: PluginCall) {
        val port = call.getInt("port", 3000) ?: 3000
        val serviceName = call.getString("serviceName", "AetherNetNode") ?: "AetherNetNode"
        val mgr = ensureNsd()
        if (mgr == null) {
            call.reject("Android NsdManager is unavailable on this device.")
            return
        }

        stopNsdInternal(mgr)

        val info = NsdServiceInfo().apply {
            this.serviceName = serviceName
            this.serviceType = "_aethernet._tcp."
            this.port = port
        }

        val settled = AtomicBoolean(false)
        registrationListener = object : NsdManager.RegistrationListener {
            override fun onServiceRegistered(nsdServiceInfo: NsdServiceInfo) {
                if (settled.compareAndSet(false, true)) {
                    val res = JSObject()
                    res.put("registeredName", nsdServiceInfo.serviceName)
                    res.put("port", port)
                    call.resolve(res)
                }
            }
            override fun onRegistrationFailed(serviceInfo: NsdServiceInfo, errorCode: Int) {
                if (settled.compareAndSet(false, true)) {
                    call.reject("NSD registration failed ($errorCode)")
                }
            }
            override fun onServiceUnregistered(arg0: NsdServiceInfo) {}
            override fun onUnregistrationFailed(serviceInfo: NsdServiceInfo, errorCode: Int) {}
        }

        try {
            mgr.registerService(info, NsdManager.PROTOCOL_DNS_SD, registrationListener)
        } catch (e: Exception) {
            if (settled.compareAndSet(false, true)) {
                call.reject("NSD registerService failed: ${e.message}")
            }
        }
    }

    @PluginMethod
    fun discoverPeers(call: PluginCall) {
        val mgr = ensureNsd()
        if (mgr == null) {
            call.reject("Android NsdManager is unavailable on this device.")
            return
        }

        discoveredServices.clear()
        discoveryListener?.let {
            try { mgr.stopServiceDiscovery(it) } catch (_: Exception) {}
        }

        discoveryListener = object : NsdManager.DiscoveryListener {
            override fun onDiscoveryStarted(regType: String) {}
            override fun onServiceFound(service: NsdServiceInfo) {
                if (!service.serviceType.contains("_aethernet")) return
                try {
                    mgr.resolveService(service, object : NsdManager.ResolveListener {
                        override fun onResolveFailed(serviceInfo: NsdServiceInfo, errorCode: Int) {}
                        override fun onServiceResolved(resolved: NsdServiceInfo) {
                            val obj = JSObject()
                            obj.put("name", resolved.serviceName)
                            obj.put("host", resolved.host?.hostAddress ?: "")
                            obj.put("port", resolved.port)
                            discoveredServices[resolved.serviceName] = obj
                        }
                    })
                } catch (_: Exception) {}
            }
            override fun onServiceLost(service: NsdServiceInfo) {
                discoveredServices.remove(service.serviceName)
            }
            override fun onDiscoveryStopped(serviceType: String) {}
            override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) {}
            override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) {}
        }

        try {
            mgr.discoverServices("_aethernet._tcp.", NsdManager.PROTOCOL_DNS_SD, discoveryListener)
        } catch (e: Exception) {
            call.reject("NSD discoverServices failed: ${e.message}")
            return
        }

        val immediate = JSObject()
        val arr = JSArray()
        for (item in discoveredServices.values) arr.put(item)
        immediate.put("peers", arr)
        call.resolve(immediate)
    }

    @PluginMethod
    fun getDiscoveredPeers(call: PluginCall) {
        val out = JSObject()
        val arr = JSArray()
        for (item in discoveredServices.values) arr.put(item)
        out.put("peers", arr)
        call.resolve(out)
    }

    @PluginMethod
    fun stopAll(call: PluginCall) {
        ensureNsd()?.let { stopNsdInternal(it) }
        call.resolve(JSObject().put("stopped", true))
    }

    private fun stopNsdInternal(mgr: NsdManager) {
        registrationListener?.let {
            try { mgr.unregisterService(it) } catch (_: Exception) {}
        }
        registrationListener = null
        discoveryListener?.let {
            try { mgr.stopServiceDiscovery(it) } catch (_: Exception) {}
        }
        discoveryListener = null
    }
}
