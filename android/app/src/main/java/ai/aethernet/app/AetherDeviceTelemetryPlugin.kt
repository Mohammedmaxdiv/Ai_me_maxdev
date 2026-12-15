package ai.aethernet.app

import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.ConnectivityManager
import android.net.LinkProperties
import android.os.BatteryManager
import android.os.Build
import android.os.PowerManager
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.net.Inet4Address

@CapacitorPlugin(name = "AetherDeviceTelemetry")
class AetherDeviceTelemetryPlugin : Plugin() {

    @PluginMethod
    fun getDeviceTelemetry(call: PluginCall) {
        val result = JSObject()
        result.put("timestamp", System.currentTimeMillis())
        result.put("cpuLogicalCores", Runtime.getRuntime().availableProcessors())
        result.put("platformLabel", "Android ${Build.VERSION.RELEASE} (${Build.MODEL})")

        // Physical RAM via Android ActivityManager
        try {
            val am = context.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
            if (am != null) {
                val memInfo = ActivityManager.MemoryInfo()
                am.getMemoryInfo(memInfo)
                val totalMb = (memInfo.totalMem / (1024.0 * 1024.0)).toInt()
                val availMb = (memInfo.availMem / (1024.0 * 1024.0)).toInt()
                result.put("ramTotalMb", totalMb)
                result.put("ramAvailableMb", availMb)
                result.put("ramUsedMb", (totalMb - availMb).coerceAtLeast(0))
            }
        } catch (_: Exception) {
            // Leave null cleanly if restricted
        }

        // Battery level, charging state, and battery sensor temperature
        try {
            val bm = context.getSystemService(Context.BATTERY_SERVICE) as? BatteryManager
            val level = bm?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
            if (level != null && level in 0..100) {
                result.put("batteryLevelPercent", level)
            }
            val batteryIntent = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
            if (batteryIntent != null) {
                val status = batteryIntent.getIntExtra(BatteryManager.EXTRA_STATUS, -1)
                val isCharging = status == BatteryManager.BATTERY_STATUS_CHARGING ||
                    status == BatteryManager.BATTERY_STATUS_FULL
                result.put("batteryCharging", isCharging)

                val tempTenths = batteryIntent.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, Int.MIN_VALUE)
                if (tempTenths > -1000 && tempTenths < 1500) {
                    result.put("thermalCelsius", tempTenths / 10.0)
                }
            }
        } catch (_: Exception) {
            // Unavailable
        }

        // Thermal headroom / status on Android 10+
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try {
                val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
                if (pm != null) {
                    val statusLabel = when (pm.currentThermalStatus) {
                        PowerManager.THERMAL_STATUS_NONE -> "طبيعي"
                        PowerManager.THERMAL_STATUS_LIGHT -> "دافئ قليلاً"
                        PowerManager.THERMAL_STATUS_MODERATE -> "متوسط الحرارة"
                        PowerManager.THERMAL_STATUS_SEVERE -> "مرتفع الحرارة"
                        PowerManager.THERMAL_STATUS_CRITICAL -> "حرج"
                        else -> "غير متاح"
                    }
                    result.put("thermalStatusLabel", statusLabel)
                }
            } catch (_: Exception) {
                // Unavailable
            }
        }

        // Wi-Fi / LAN IPv4 address if active
        try {
            val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager
            val activeNet = cm?.activeNetwork
            val props: LinkProperties? = cm?.getLinkProperties(activeNet)
            val ipv4 = props?.linkAddresses
                ?.map { it.address }
                ?.firstOrNull { it is Inet4Address && !it.isLoopbackAddress }
                ?.hostAddress
            if (ipv4 != null) {
                result.put("wifiIpAddress", ipv4)
            }
        } catch (_: Exception) {
            // Unavailable
        }

        call.resolve(result)
    }
}
