package ru.galaxy.companion

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView

class MainActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(32, 40, 32, 32)
        }
        root.addView(TextView(this).apply {
            text = "Galaxy Companion"
            textSize = 24f
        })
        root.addView(TextView(this).apply {
            text = "\nАвтопанель для Kiwi Browser. Разрешите показ поверх окон и включите службу наблюдения в настройках специальных возможностей. Панель будет появляться при переходе в Kiwi и скрываться при выходе из него. Запуск JavaScript в самой вкладке пока не подключён."
            textSize = 15f
        })
        root.addView(Button(this).apply {
            text = "1. Разрешить плавающее окно"
            setOnClickListener {
                if (!Settings.canDrawOverlays(this@MainActivity)) {
                    startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName")))
                }
            }
        })
        root.addView(Button(this).apply {
            text = "2. Включить автозапуск для Kiwi"
            setOnClickListener {
                startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
            }
        })
        root.addView(Button(this).apply {
            text = "Показать панель сейчас"
            setOnClickListener {
                if (Settings.canDrawOverlays(this@MainActivity)) {
                    startService(Intent(this@MainActivity, FloatingPanelService::class.java))
                } else {
                    startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName")))
                }
            }
        })
        root.addView(Button(this).apply {
            text = "Открыть Galaxy в Kiwi"
            setOnClickListener {
                val launch = packageManager.getLaunchIntentForPackage("com.kiwibrowser.browser")
                    ?: Intent(Intent.ACTION_VIEW, Uri.parse("https://galaxy.mobstudio.ru/web/"))
                launch.action = Intent.ACTION_VIEW
                launch.data = Uri.parse("https://galaxy.mobstudio.ru/web/")
                startActivity(launch)
            }
        })
        setContentView(root)
    }
}
