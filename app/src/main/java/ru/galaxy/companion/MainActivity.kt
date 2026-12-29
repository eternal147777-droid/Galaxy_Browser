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
            text = "Galaxy Companion\n\nКомпаньон для Kiwi Browser. Исходный игровой скрипт не изменяется."
            textSize = 20f
        })
        root.addView(TextView(this).apply {
            text = "\nСледующий этап: безопасный способ первичного запуска скрипта в открытой вкладке и канал команд к нему."
            textSize = 15f
        })
        root.addView(Button(this).apply {
            text = "Разрешить плавающее окно"
            setOnClickListener {
                if (!Settings.canDrawOverlays(this@MainActivity)) {
                    startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                        Uri.parse("package:$packageName")))
                }
            }
        })
        root.addView(Button(this).apply {
            text = "Открыть Galaxy в Kiwi"
            setOnClickListener {
                val launch = packageManager.getLaunchIntentForPackage("com.kiwibrowser.browser")
                if (launch != null) {
                    launch.action = Intent.ACTION_VIEW
                    launch.data = Uri.parse("https://galaxy.mobstudio.ru/web/")
                    startActivity(launch)
                } else {
                    startActivity(Intent(Intent.ACTION_VIEW,
                        Uri.parse("https://galaxy.mobstudio.ru/web/")))
                }
            }
        })
        setContentView(root)
    }
}
