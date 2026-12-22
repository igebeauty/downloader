package org.omnidownloader.app

import android.app.Application
import com.yausername.aria2c.Aria2c
import com.yausername.ffmpeg.FFmpeg
import com.yausername.youtubedl_android.YoutubeDL

class OmniApp : Application() {
    companion object {
        @Volatile
        var engineReady: Boolean = false
            private set

        @Volatile
        var initError: String? = null
            private set
    }

    override fun onCreate() {
        super.onCreate()
        try {
            YoutubeDL.getInstance().init(this)
            FFmpeg.getInstance().init(this)
            Aria2c.getInstance().init(this)
            engineReady = true
        } catch (t: Throwable) {
            initError = t.message ?: "Failed to initialize native media engine"
            engineReady = false
        }
    }
}
