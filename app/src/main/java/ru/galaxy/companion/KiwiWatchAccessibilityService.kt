package ru.galaxy.companion

import android.accessibilityservice.AccessibilityService
import android.content.Intent
import android.view.accessibility.AccessibilityEvent

class KiwiWatchAccessibilityService : AccessibilityService() {
    private var panelRequested = false

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        val foregroundPackage = event?.packageName?.toString() ?: return
        if (foregroundPackage == "com.kiwibrowser.browser") {
            if (!panelRequested) {
                panelRequested = true
                startService(Intent(this, FloatingPanelService::class.java))
            }
        } else if (panelRequested) {
            panelRequested = false
            stopService(Intent(this, FloatingPanelService::class.java))
        }
    }

    override fun onInterrupt() = Unit

    override fun onDestroy() {
        stopService(Intent(this, FloatingPanelService::class.java))
        super.onDestroy()
    }
}
