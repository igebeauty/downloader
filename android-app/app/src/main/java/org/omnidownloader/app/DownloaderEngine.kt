package org.omnidownloader.app

import android.content.Context
import android.media.MediaScannerConnection
import android.net.Uri
import android.os.Environment
import com.yausername.youtubedl_android.YoutubeDL
import com.yausername.youtubedl_android.YoutubeDLRequest
import java.io.File
import java.io.FileOutputStream
import java.util.UUID

data class DownloadTaskItem(
    val id: String = UUID.randomUUID().toString(),
    val title: String,
    val urlOrPath: String,
    val platform: String,
    val format: String,
    val status: String = "Queued",
    val progress: Int = 0,
    val etaSeconds: Long = 0,
    val outputFilePath: String? = null,
    val errorMessage: String? = null,
    val logs: List<String> = emptyList()
)

data class ArchiveSubscription(
    val id: String = UUID.randomUUID().toString(),
    val name: String,
    val url: String,
    val format: String,
    val folder: String,
    val autoQueue: Boolean
)

data class MediaMetadataDraft(
    val title: String = "",
    val artist: String = "",
    val album: String = "",
    val genre: String = "",
    val year: String = "",
    val track: String = "",
    val comment: String = ""
)

object DownloaderEngine {
    fun detectPlatform(url: String): String {
        val lower = url.lowercase()
        return when {
            "youtube.com" in lower || "youtu.be" in lower -> "YouTube"
            "rumble.com" in lower -> "Rumble"
            "bitchute.com" in lower -> "BitChute"
            "facebook.com" in lower || "fb.watch" in lower || "fb.com" in lower -> "Facebook"
            "tiktok.com" in lower -> "TikTok"
            "instagram.com" in lower -> "Instagram"
            "twitter.com" in lower || "x.com" in lower -> "X (Twitter)"
            "reddit.com" in lower || "redd.it" in lower -> "Reddit"
            "soundcloud.com" in lower -> "SoundCloud"
            "vimeo.com" in lower -> "Vimeo"
            "twitch.tv" in lower -> "Twitch"
            "bandcamp.com" in lower -> "Bandcamp"
            "bilibili.com" in lower || "b23.tv" in lower -> "Bilibili"
            "peertube" in lower -> "PeerTube"
            "spotify.com" in lower -> "Spotify"
            else -> "Web Stream"
        }
    }

    fun getOutputDir(context: Context): File {
        val publicDownloads = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
        val dir = File(publicDownloads, "OmniDownloader")
        if (!dir.exists()) {
            if (!dir.mkdirs()) {
                return File(context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS), "OmniDownloader").apply {
                    mkdirs()
                }
            }
        }
        return dir
    }

    fun executeUrlDownload(
        context: Context,
        url: String,
        format: String,
        audioBitrate: String,
        filenameTemplate: String,
        sponsorBlock: Boolean,
        embedMetadata: Boolean,
        embedThumbnail: Boolean,
        trimStart: String,
        trimEnd: String,
        useAria2c: Boolean,
        customFfmpegArgs: String,
        cookieText: String,
        processId: String,
        onProgress: (Int, Long, String) -> Unit
    ): File {
        val outDir = getOutputDir(context)
        val isAudio = format in listOf("mp3", "m4a", "flac", "opus", "wav", "aac")
        val safeTemplate = filenameTemplate.ifBlank { "%(title)s [%(id)s].%(ext)s" }
        val request = YoutubeDLRequest(url)

        request.addOption("-o", File(outDir, safeTemplate).absolutePath)
        request.addOption("--no-mtime")

        if (isAudio) {
            request.addOption("-x")
            request.addOption("--audio-format", format)
            request.addOption("--audio-quality", if (audioBitrate == "v0") "0" else audioBitrate)
            if (format == "mp3") {
                request.addOption(
                    "--postprocessor-args",
                    "ffmpeg:-c:a libmp3lame -ac 2 -ar 44100 -id3v2_version 3 -write_xing 1"
                )
            }
        } else {
            val expr = when (format) {
                "webm" -> "bestvideo[ext=webm]+bestaudio[ext=webm]/best"
                "mkv" -> "bestvideo+bestaudio/best"
                else -> "bestvideo[height<=1080][ext=mp4]+bestaudio[ext=m4a]/best[height<=1080]/best"
            }
            request.addOption("-f", expr)
            request.addOption("--merge-output-format", format)
        }

        if (embedMetadata) request.addOption("--embed-metadata")
        if (embedThumbnail && format != "wav" && format != "opus") {
            request.addOption("--embed-thumbnail")
        }
        if (sponsorBlock) {
            request.addOption("--sponsorblock-remove", "sponsor,selfpromo")
        }
        if (trimStart.isNotBlank() || trimEnd.isNotBlank()) {
            val s = trimStart.ifBlank { "0:00" }
            val e = trimEnd.ifBlank { "inf" }
            request.addOption("--download-sections", "*$s-$e")
        }
        if (useAria2c) {
            request.addOption("--downloader", "libaria2c.so")
        }
        if (customFfmpegArgs.isNotBlank()) {
            request.addOption("--postprocessor-args", "ffmpeg:$customFfmpegArgs")
        }

        var cookieFile: File? = null
        if (cookieText.isNotBlank()) {
            cookieFile = File(context.cacheDir, "cookies_${UUID.randomUUID()}.txt")
            cookieFile.writeText(cookieText)
            request.addOption("--cookies", cookieFile.absolutePath)
        }

        val beforeFiles = outDir.listFiles()?.map { it.absolutePath }?.toSet() ?: emptySet()
        try {
            YoutubeDL.getInstance().execute(request, processId) { progress, etaInSeconds, line ->
                onProgress(progress.toInt().coerceIn(0, 99), etaInSeconds, line)
            }
        } finally {
            cookieFile?.delete()
        }

        val produced = outDir.listFiles()
            ?.filter { it.isFile && it.absolutePath !in beforeFiles && !it.name.endsWith(".part") }
            ?.maxByOrNull { it.lastModified() }
            ?: outDir.listFiles()?.maxByOrNull { it.lastModified() }
            ?: throw IllegalStateException("Download finished but no output file was found.")

        MediaScannerConnection.scanFile(context, arrayOf(produced.absolutePath), null, null)
        return produced
    }

    fun convertLocalUriWithFfmpeg(
        context: Context,
        sourceUri: Uri,
        displayName: String,
        targetFormat: String,
        audioBitrate: String,
        trimStart: String,
        trimEnd: String,
        customFfmpegArgs: String,
        onLog: (String) -> Unit
    ): File {
        val ffmpegBin = File(context.applicationInfo.nativeLibraryDir, "libffmpeg.so")
        if (!ffmpegBin.exists()) {
            throw IllegalStateException("Bundled libffmpeg.so not found in nativeLibraryDir")
        }

        val tempIn = File(context.cacheDir, "input_${UUID.randomUUID()}_${displayName.replace("[^a-zA-Z0-9._-]".toRegex(), "_")}")
        context.contentResolver.openInputStream(sourceUri)?.use { input ->
            FileOutputStream(tempIn).use { output ->
                input.copyTo(output)
            }
        } ?: throw IllegalStateException("Unable to read selected file")

        val outDir = getOutputDir(context)
        val baseName = displayName.substringBeforeLast('.').replace("[^a-zA-Z0-9._-]".toRegex(), "_").ifBlank { "converted" }
        val outFile = File(outDir, "${baseName}_${System.currentTimeMillis() % 10000}.$targetFormat")

        val cmd = mutableListOf(ffmpegBin.absolutePath, "-y")
        if (trimStart.isNotBlank()) cmd += listOf("-ss", trimStart)
        if (trimEnd.isNotBlank()) cmd += listOf("-to", trimEnd)
        cmd += listOf("-i", tempIn.absolutePath)

        val isAudio = targetFormat in listOf("mp3", "m4a", "flac", "opus", "wav", "aac")
        if (targetFormat == "gif") {
            cmd += listOf("-vf", "fps=15,scale=640:-1:flags=lanczos")
        } else if (isAudio) {
            cmd += listOf("-vn", "-map_metadata", "-1", "-ac", "2")
            when (targetFormat) {
                "mp3" -> {
                    cmd += listOf("-c:a", "libmp3lame", "-ar", "44100", "-id3v2_version", "3", "-write_xing", "1")
                    if (audioBitrate == "v0") cmd += listOf("-q:a", "0") else cmd += listOf("-b:a", audioBitrate)
                }
                "m4a", "aac" -> cmd += listOf("-c:a", "aac", "-b:a", audioBitrate, "-movflags", "+faststart")
                "flac" -> cmd += listOf("-c:a", "flac")
                "opus" -> cmd += listOf("-c:a", "libopus", "-b:a", "160k", "-ar", "48000")
                "wav" -> cmd += listOf("-c:a", "pcm_s16le")
            }
        } else {
            cmd += listOf("-c:v", "libx264", "-preset", "fast", "-pix_fmt", "yuv420p", "-c:a", "aac", "-ac", "2", "-b:a", "192k")
            if (targetFormat == "mp4") cmd += listOf("-movflags", "+faststart")
        }

        if (customFfmpegArgs.isNotBlank()) {
            cmd += customFfmpegArgs.trim().split(Regex("\\s+"))
        }
        cmd += outFile.absolutePath

        try {
            val pb = ProcessBuilder(cmd).redirectErrorStream(true)
            pb.environment()["LD_LIBRARY_PATH"] = context.applicationInfo.nativeLibraryDir
            val proc = pb.start()
            proc.inputStream.bufferedReader().forEachLine { line -> onLog(line) }
            val code = proc.waitFor()
            if (code != 0 || !outFile.exists() || outFile.length() == 0L) {
                throw IllegalStateException("FFmpeg exited with status $code")
            }
            MediaScannerConnection.scanFile(context, arrayOf(outFile.absolutePath), null, null)
            return outFile
        } finally {
            tempIn.delete()
        }
    }

    fun updateFileMetadata(
        context: Context,
        targetPath: String,
        metadata: MediaMetadataDraft
    ): File {
        val targetFile = File(targetPath)
        if (!targetFile.exists()) {
            throw IllegalStateException("Output file not found.")
        }
        val ffmpegBin = File(context.applicationInfo.nativeLibraryDir, "libffmpeg.so")
        if (!ffmpegBin.exists()) {
            throw IllegalStateException("Bundled libffmpeg.so not found in nativeLibraryDir")
        }

        val ext = targetFile.extension.lowercase()
        val tmpOut = File(targetFile.parentFile ?: context.cacheDir, ".meta_${UUID.randomUUID().toString().take(8)}.$ext")

        val cmd = mutableListOf(
            ffmpegBin.absolutePath, "-y",
            "-i", targetFile.absolutePath,
            "-map", "0",
            "-c", "copy",
            "-metadata", "title=${metadata.title.trim()}",
            "-metadata", "artist=${metadata.artist.trim()}",
            "-metadata", "album=${metadata.album.trim()}",
            "-metadata", "genre=${metadata.genre.trim()}",
            "-metadata", "date=${metadata.year.trim()}",
            "-metadata", "track=${metadata.track.trim()}",
            "-metadata", "comment=${metadata.comment.trim()}"
        )

        if (ext == "mp3") {
            cmd += listOf("-id3v2_version", "3", "-write_xing", "1")
        } else if (ext == "mp4" || ext == "m4a") {
            cmd += listOf("-movflags", "+faststart")
        }
        cmd += tmpOut.absolutePath

        try {
            val pb = ProcessBuilder(cmd).redirectErrorStream(true)
            pb.environment()["LD_LIBRARY_PATH"] = context.applicationInfo.nativeLibraryDir
            val proc = pb.start()
            proc.inputStream.bufferedReader().readText()
            val code = proc.waitFor()
            if (code != 0 || !tmpOut.exists() || tmpOut.length() == 0L) {
                throw IllegalStateException("FFmpeg metadata update exited with status $code")
            }
            if (!tmpOut.renameTo(targetFile)) {
                tmpOut.copyTo(targetFile, overwrite = true)
                tmpOut.delete()
            }
            MediaScannerConnection.scanFile(context, arrayOf(targetFile.absolutePath), null, null)
            return targetFile
        } catch (t: Throwable) {
            tmpOut.delete()
            throw t
        }
    }

    fun runBinaryCommand(context: Context, rawCmd: String): String {
        val tokens = rawCmd.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }
        if (tokens.isEmpty()) return "Enter a command (e.g. ffmpeg -version or yt-dlp --version)."
        val natDir = context.applicationInfo.nativeLibraryDir
        val exe = when (tokens[0]) {
            "ffmpeg" -> File(natDir, "libffmpeg.so").absolutePath
            "aria2c" -> File(natDir, "libaria2c.so").absolutePath
            "yt-dlp" -> {
                val res = YoutubeDL.getInstance().version(context)
                return "yt-dlp $res (offline bundled engine)"
            }
            else -> return "Supported offline binaries: ffmpeg, yt-dlp, aria2c"
        }
        val cmd = listOf(exe) + tokens.drop(1)
        val pb = ProcessBuilder(cmd).redirectErrorStream(true)
        pb.environment()["LD_LIBRARY_PATH"] = natDir
        val proc = pb.start()
        val out = proc.inputStream.bufferedReader().readText()
        proc.waitFor()
        return out.ifBlank { "(no output)" }
    }
}
