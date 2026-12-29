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
            text = "\nКомпаньон для Kiwi Browser. Исходный скрипт хранится в приложении без изменения его логики. Связь с JavaScript вкладки пока не подключена."
            textSize = 15f
        })
        root.addView(Button(this).apply {
            text = "Разрешить плавающее окно"
            setOnClickListener {
                if (!Settings.canDrawOverlays(this@MainActivity)) {
                    startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName")))
                }
            }
        })
        root.addView(Button(this).apply {
            text = "Показать плавающую панель"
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
