package ru.galaxy.companion

import android.app.Service
import android.content.Intent
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.IBinder
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

class FloatingPanelService : Service() {
    private lateinit var wm: WindowManager
    private var panel: View? = null

    override fun onCreate() {
        super.onCreate()
        wm = getSystemService(WINDOW_SERVICE) as WindowManager
        showPanel()
    }

    private fun showPanel() {
        if (panel != null) return
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(12, 10, 12, 10)
            background = GradientDrawable().apply {
                setColor(Color.rgb(17, 24, 35))
                setStroke(2, Color.rgb(69, 151, 196))
                cornerRadius = 14f
            }
        }
        val header = TextView(this).apply {
            text = "GALAXY PiB  •  COMPANION"
            setTextColor(Color.rgb(120, 213, 255))
            textSize = 13f
            typeface = Typeface.DEFAULT_BOLD
            setPadding(4, 2, 4, 10)
        }
        root.addView(header)
        val state = TextView(this).apply {
            text = "Связь с Kiwi: не подключена"
            setTextColor(Color.WHITE)
            textSize = 12f
            setPadding(4, 4, 4, 8)
        }
        root.addView(state)
        val note = TextView(this).apply {
            text = "Сначала требуется безопасно запустить скрипт во вкладке. Команды пока не отправляются."
            setTextColor(Color.LTGRAY)
            textSize = 11f
            setPadding(4, 2, 4, 8)
        }
        root.addView(note)
        val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
        fun action(label: String, onClick: () -> Unit) {
            row.addView(Button(this).apply {
                text = label
                textSize = 11f
                setOnClickListener { onClick() }
            }, LinearLayout.LayoutParams(0, -2, 1f))
        }
        action("Открыть") {
            val i = packageManager.getLaunchIntentForPackage("com.kiwibrowser.browser")
                ?: Intent(Intent.ACTION_VIEW, android.net.Uri.parse("https://galaxy.mobstudio.ru/web/"))
            i.action = Intent.ACTION_VIEW
            i.data = android.net.Uri.parse("https://galaxy.mobstudio.ru/web/")
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            startActivity(i)
        }
        action("Скрыть") { stopSelf() }
        root.addView(row)

        val params = WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
            PixelFormat.TRANSLUCENT
        ).apply {
            gravity = Gravity.TOP or Gravity.END
            x = 18
            y = 160
        }
        var downX = 0f; var downY = 0f; var startX = 0; var startY = 0
        header.setOnTouchListener { _, e ->
            when (e.action) {
                MotionEvent.ACTION_DOWN -> { downX=e.rawX; downY=e.rawY; startX=params.x; startY=params.y; true }
                MotionEvent.ACTION_MOVE -> {
                    params.x = (startX + downX - e.rawX).toInt()
                    params.y = (startY + e.rawY - downY).toInt()
                    wm.updateViewLayout(root, params); true
                }
                else -> true
            }
        }
        wm.addView(root, params)
        panel = root
    }

    override fun onDestroy() {
        panel?.let { wm.removeView(it) }
        panel = null
        super.onDestroy()
    }
    override fun onBind(intent: Intent?): IBinder? = null
}
