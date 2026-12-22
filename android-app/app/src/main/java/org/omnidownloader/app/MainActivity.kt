package org.omnidownloader.app

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.OpenableColumns
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import com.yausername.youtubedl_android.YoutubeDL
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File

class MainActivity : ComponentActivity() {
    private var sharedUrlState = mutableStateOf("")

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        handleIncomingIntent(intent)
        setContent {
            OmniDownloaderAndroidApp(initialSharedUrl = sharedUrlState.value)
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleIncomingIntent(intent)
    }

    private fun handleIncomingIntent(intent: Intent?) {
        if (intent?.action == Intent.ACTION_SEND && intent.type == "text/plain") {
            val shared = intent.getStringExtra(Intent.EXTRA_TEXT)?.trim().orEmpty()
            if (shared.isNotEmpty()) {
                sharedUrlState.value = shared
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun OmniDownloaderAndroidApp(initialSharedUrl: String) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    val prefs = remember { context.getSharedPreferences("omni_prefs", android.content.Context.MODE_PRIVATE) }
    var darkTheme by remember { mutableStateOf(prefs.getBoolean("dark_mode", false)) }
    var dynamicColors by remember { mutableStateOf(prefs.getBoolean("dynamic_colors", true)) }
    var autoUpdateYtDlp by remember { mutableStateOf(prefs.getBoolean("auto_update_ytdlp", true)) }
    var ytdlpVersion by remember { mutableStateOf(YoutubeDL.getInstance().version(context) ?: "Bundled") }
    val initialYtdlpVersion = remember {
        val saved = prefs.getString("initial_ytdlp_version", null)
        if (saved == null) {
            prefs.edit().putString("initial_ytdlp_version", ytdlpVersion).apply()
            ytdlpVersion
        } else saved
    }

    var selectedTab by remember { mutableIntStateOf(0) }
    var showSettings by remember { mutableStateOf(false) }
    var metadataTargetTask by remember { mutableStateOf<DownloadTaskItem?>(null) }
    var statusMessage by remember { mutableStateOf<String?>(null) }

    var grabMode by remember { mutableIntStateOf(0) }
    var urlInput by remember { mutableStateOf(initialSharedUrl) }
    LaunchedEffect(initialSharedUrl) {
        if (initialSharedUrl.isNotBlank()) urlInput = initialSharedUrl
    }
    var pickedUri by remember { mutableStateOf<Uri?>(null) }
    var pickedName by remember { mutableStateOf("") }
    var selectedFormat by remember { mutableStateOf("mp3") }
    var audioBitrate by remember { mutableStateOf("320k") }
    var showAdvanced by remember { mutableStateOf(false) }
    var filenameTemplate by remember { mutableStateOf("%(title)s [%(id)s].%(ext)s") }
    var trimStart by remember { mutableStateOf("") }
    var trimEnd by remember { mutableStateOf("") }
    var customFfmpegArgs by remember { mutableStateOf("") }
    var sponsorBlock by remember { mutableStateOf(true) }
    var embedMetadata by remember { mutableStateOf(true) }
    var embedThumbnail by remember { mutableStateOf(true) }
    var useAria2c by remember { mutableStateOf(false) }
    var cookieText by remember { mutableStateOf(prefs.getString("cookies_txt", "") ?: "") }

    val queue = remember { mutableStateListOf<DownloadTaskItem>() }
    val archiveList = remember { mutableStateListOf<ArchiveSubscription>() }

    val permissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { }

    LaunchedEffect(Unit) {
        val perms = mutableListOf<String>()
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            perms += Manifest.permission.POST_NOTIFICATIONS
        }
        if (Build.VERSION.SDK_INT <= 29 &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED
        ) {
            perms += Manifest.permission.WRITE_EXTERNAL_STORAGE
        }
        if (perms.isNotEmpty()) permissionLauncher.launch(perms.toTypedArray())

        if (autoUpdateYtDlp) {
            withContext(Dispatchers.IO) {
                runCatching {
                    YoutubeDL.getInstance().updateYoutubeDL(context)
                    ytdlpVersion = YoutubeDL.getInstance().version(context) ?: ytdlpVersion
                }
            }
        }
    }

    val filePicker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) {
            pickedUri = uri
            val cursor = context.contentResolver.query(uri, null, null, null, null)
            pickedName = cursor?.use { c ->
                val idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                if (c.moveToFirst() && idx >= 0) c.getString(idx) else "media_file"
            } ?: "media_file"
        }
    }

    val colorScheme = when {
        dynamicColors && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S -> {
            if (darkTheme) dynamicDarkColorScheme(context) else dynamicLightColorScheme(context)
        }
        darkTheme -> darkColorScheme(primary = Color(0xFF60A5FA))
        else -> lightColorScheme(primary = Color(0xFF2563EB))
    }

    fun startUrlGrab() {
        val clean = urlInput.trim()
        if (clean.isEmpty()) {
            statusMessage = "Paste a video or audio URL first."
            return
        }
        val platform = DownloaderEngine.detectPlatform(clean)
        val task = DownloadTaskItem(
            title = "$platform Media",
            urlOrPath = clean,
            platform = platform,
            format = selectedFormat,
            status = "Downloading"
        )
        queue.add(0, task)
        selectedTab = 1
        scope.launch(Dispatchers.IO) {
            try {
                val outFile = DownloaderEngine.executeUrlDownload(
                    context = context,
                    url = clean,
                    format = selectedFormat,
                    audioBitrate = audioBitrate,
                    filenameTemplate = filenameTemplate,
                    sponsorBlock = sponsorBlock,
                    embedMetadata = embedMetadata,
                    embedThumbnail = embedThumbnail,
                    trimStart = trimStart,
                    trimEnd = trimEnd,
                    useAria2c = useAria2c,
                    customFfmpegArgs = customFfmpegArgs,
                    cookieText = cookieText,
                    processId = task.id
                ) { pct, eta, line ->
                    val idx = queue.indexOfFirst { it.id == task.id }
                    if (idx >= 0) {
                        val curr = queue[idx]
                        queue[idx] = curr.copy(
                            status = if (pct >= 98) "Converting" else "Downloading",
                            progress = pct,
                            etaSeconds = eta,
                            logs = (curr.logs + line).takeLast(12)
                        )
                    }
                }
                val idx = queue.indexOfFirst { it.id == task.id }
                if (idx >= 0) {
                    queue[idx] = queue[idx].copy(
                        title = outFile.name,
                        status = "Completed",
                        progress = 100,
                        outputFilePath = outFile.absolutePath
                    )
                }
            } catch (t: Throwable) {
                val idx = queue.indexOfFirst { it.id == task.id }
                if (idx >= 0) {
                    queue[idx] = queue[idx].copy(
                        status = "Error",
                        errorMessage = t.message ?: "Extraction failed"
                    )
                }
            }
        }
    }

    fun startLocalFileConversion() {
        val uri = pickedUri ?: run {
            statusMessage = "Select a local media file first."
            return
        }
        val task = DownloadTaskItem(
            title = pickedName.ifBlank { "Local File" },
            urlOrPath = uri.toString(),
            platform = "Local File",
            format = selectedFormat,
            status = "Converting",
            progress = 15
        )
        queue.add(0, task)
        selectedTab = 1
        scope.launch(Dispatchers.IO) {
            try {
                val outFile = DownloaderEngine.convertLocalUriWithFfmpeg(
                    context = context,
                    sourceUri = uri,
                    displayName = pickedName,
                    targetFormat = selectedFormat,
                    audioBitrate = audioBitrate,
                    trimStart = trimStart,
                    trimEnd = trimEnd,
                    customFfmpegArgs = customFfmpegArgs
                ) { line ->
                    val idx = queue.indexOfFirst { it.id == task.id }
                    if (idx >= 0) {
                        val curr = queue[idx]
                        queue[idx] = curr.copy(logs = (curr.logs + line).takeLast(12))
                    }
                }
                val idx = queue.indexOfFirst { it.id == task.id }
                if (idx >= 0) {
                    queue[idx] = queue[idx].copy(
                        title = outFile.name,
                        status = "Completed",
                        progress = 100,
                        outputFilePath = outFile.absolutePath
                    )
                }
            } catch (t: Throwable) {
                val idx = queue.indexOfFirst { it.id == task.id }
                if (idx >= 0) {
                    queue[idx] = queue[idx].copy(status = "Error", errorMessage = t.message)
                }
            }
        }
    }

    MaterialTheme(colorScheme = colorScheme) {
        Scaffold(
            topBar = {
                TopAppBar(
                    title = { Text("OmniDownloader", fontWeight = FontWeight.Bold) },
                    actions = {
                        IconButton(onClick = { showSettings = true }) {
                            Icon(Icons.Default.Settings, contentDescription = "Settings")
                        }
                    }
                )
            },
            bottomBar = {
                NavigationBar {
                    NavigationBarItem(
                        selected = selectedTab == 0,
                        onClick = { selectedTab = 0 },
                        icon = { Icon(Icons.Default.PlayArrow, contentDescription = null) },
                        label = { Text("Grab") }
                    )
                    NavigationBarItem(
                        selected = selectedTab == 1,
                        onClick = { selectedTab = 1 },
                        icon = { Icon(Icons.Default.List, contentDescription = null) },
                        label = { Text("Queue (${queue.size})") }
                    )
                    NavigationBarItem(
                        selected = selectedTab == 2,
                        onClick = { selectedTab = 2 },
                        icon = { Icon(Icons.Default.Star, contentDescription = null) },
                        label = { Text("Archive") }
                    )
                    NavigationBarItem(
                        selected = selectedTab == 3,
                        onClick = { selectedTab = 3 },
                        icon = { Icon(Icons.Default.Build, contentDescription = null) },
                        label = { Text("Terminal") }
                    )
                }
            }
        ) { innerPadding ->
            Box(modifier = Modifier.padding(innerPadding).fillMaxSize()) {
                when (selectedTab) {
                    0 -> GrabTab(
                        grabMode = grabMode,
                        onModeChange = { grabMode = it },
                        urlInput = urlInput,
                        onUrlChange = { urlInput = it },
                        pickedName = pickedName,
                        onPickFile = { filePicker.launch(arrayOf("video/*", "audio/*")) },
                        selectedFormat = selectedFormat,
                        onFormatChange = { selectedFormat = it },
                        audioBitrate = audioBitrate,
                        onBitrateChange = { audioBitrate = it },
                        showAdvanced = showAdvanced,
                        onToggleAdvanced = { showAdvanced = !showAdvanced },
                        filenameTemplate = filenameTemplate,
                        onTemplateChange = { filenameTemplate = it },
                        trimStart = trimStart,
                        onTrimStartChange = { trimStart = it },
                        trimEnd = trimEnd,
                        onTrimEndChange = { trimEnd = it },
                        customFfmpegArgs = customFfmpegArgs,
                        onCustomFfmpegChange = { customFfmpegArgs = it },
                        sponsorBlock = sponsorBlock,
                        onSponsorBlockChange = { sponsorBlock = it },
                        embedMetadata = embedMetadata,
                        onEmbedMetadataChange = { embedMetadata = it },
                        embedThumbnail = embedThumbnail,
                        onEmbedThumbnailChange = { embedThumbnail = it },
                        useAria2c = useAria2c,
                        onUseAria2cChange = { useAria2c = it },
                        statusMessage = statusMessage,
                        onSubmit = { if (grabMode == 0) startUrlGrab() else startLocalFileConversion() }
                    )

                    1 -> QueueTab(
                        queue = queue,
                        onCancel = { id -> YoutubeDL.getInstance().destroyProcessById(id) },
                        onDelete = { id -> queue.removeAll { it.id == id } },
                        onEditMetadata = { item -> metadataTargetTask = item },
                        onOpenFile = { path ->
                            val file = File(path)
                            val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
                            val viewIntent = Intent(Intent.ACTION_VIEW).apply {
                                setDataAndType(uri, "*/*")
                                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                            }
                            runCatching { context.startActivity(Intent.createChooser(viewIntent, "Open Media")) }
                        }
                    )

                    2 -> ArchiveTab(
                        subscriptions = archiveList,
                        onAdd = { name, url, fmt ->
                            archiveList.add(0, ArchiveSubscription(name = name, url = url, format = fmt, folder = "OmniDownloader", autoQueue = true))
                        },
                        onDelete = { id -> archiveList.removeAll { it.id == id } },
                        onQueueNow = { sub ->
                            urlInput = sub.url
                            selectedFormat = sub.format
                            startUrlGrab()
                        }
                    )

                    3 -> TerminalTab(
                        context = context,
                        cookieText = cookieText,
                        onSaveCookies = { txt ->
                            cookieText = txt
                            prefs.edit().putString("cookies_txt", txt).apply()
                            statusMessage = "Cookies saved locally on device"
                        }
                    )
                }
            }
        }

        metadataTargetTask?.let { target ->
            val path = target.outputFilePath
            if (path != null) {
                var title by remember(target.id) { mutableStateOf(target.title.substringBeforeLast('.')) }
                var artist by remember(target.id) { mutableStateOf("") }
                var album by remember(target.id) { mutableStateOf("") }
                var genre by remember(target.id) { mutableStateOf("") }
                var year by remember(target.id) { mutableStateOf("") }
                var track by remember(target.id) { mutableStateOf("") }
                var comment by remember(target.id) { mutableStateOf("") }
                var saving by remember(target.id) { mutableStateOf(false) }

                AlertDialog(
                    onDismissRequest = { if (!saving) metadataTargetTask = null },
                    title = { Text("Edit Metadata (Optional)") },
                    text = {
                        Column(
                            modifier = Modifier.verticalScroll(rememberScrollState()),
                            verticalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            OutlinedTextField(value = title, onValueChange = { title = it }, label = { Text("Title") }, singleLine = true)
                            OutlinedTextField(value = artist, onValueChange = { artist = it }, label = { Text("Artist / Creator") }, singleLine = true)
                            OutlinedTextField(value = album, onValueChange = { album = it }, label = { Text("Album / Series") }, singleLine = true)
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                OutlinedTextField(value = genre, onValueChange = { genre = it }, label = { Text("Genre") }, singleLine = true, modifier = Modifier.weight(1f))
                                OutlinedTextField(value = year, onValueChange = { year = it }, label = { Text("Year") }, singleLine = true, modifier = Modifier.weight(1f))
                            }
                            OutlinedTextField(value = track, onValueChange = { track = it }, label = { Text("Track #") }, singleLine = true)
                            OutlinedTextField(value = comment, onValueChange = { comment = it }, label = { Text("Comment") }, singleLine = true)
                        }
                    },
                    confirmButton = {
                        Button(
                            enabled = !saving,
                            onClick = {
                                saving = true
                                scope.launch(Dispatchers.IO) {
                                    runCatching {
                                        DownloaderEngine.updateFileMetadata(
                                            context = context,
                                            targetPath = path,
                                            metadata = MediaMetadataDraft(title, artist, album, genre, year, track, comment)
                                        )
                                    }.onSuccess {
                                        val idx = queue.indexOfFirst { it.id == target.id }
                                        if (idx >= 0 && title.isNotBlank()) {
                                            queue[idx] = queue[idx].copy(title = title.trim())
                                        }
                                        statusMessage = "Metadata updated."
                                    }.onFailure { err ->
                                        statusMessage = err.message ?: "Failed to update metadata."
                                    }
                                    saving = false
                                    metadataTargetTask = null
                                }
                            }
                        ) {
                            Text(if (saving) "Saving..." else "Save")
                        }
                    },
                    dismissButton = {
                        TextButton(enabled = !saving, onClick = { metadataTargetTask = null }) {
                            Text("Cancel")
                        }
                    }
                )
            }
        }

        if (showSettings) {
            AlertDialog(
                onDismissRequest = { showSettings = false },
                title = { Text("Settings & Engine") },
                text = {
                    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text("Dark Theme")
                            Switch(checked = darkTheme, onCheckedChange = {
                                darkTheme = it
                                prefs.edit().putBoolean("dark_mode", it).apply()
                            })
                        }
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text("Material You Dynamic Colors")
                                Switch(checked = dynamicColors, onCheckedChange = {
                                    dynamicColors = it
                                    prefs.edit().putBoolean("dynamic_colors", it).apply()
                                })
                            }
                        }
                        HorizontalDivider()
                        Text("yt-dlp: $ytdlpVersion (Initial: $initialYtdlpVersion)", style = MaterialTheme.typography.bodySmall)
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text("Auto-update yt-dlp")
                            Switch(checked = autoUpdateYtDlp, onCheckedChange = {
                                autoUpdateYtDlp = it
                                prefs.edit().putBoolean("auto_update_ytdlp", it).apply()
                            })
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Button(
                                onClick = {
                                    scope.launch(Dispatchers.IO) {
                                        runCatching { YoutubeDL.getInstance().updateYoutubeDL(context) }
                                        ytdlpVersion = YoutubeDL.getInstance().version(context) ?: ytdlpVersion
                                    }
                                },
                                modifier = Modifier.weight(1f)
                            ) {
                                Text("Update yt-dlp")
                            }
                            OutlinedButton(
                                onClick = {
                                    ytdlpVersion = initialYtdlpVersion
                                    statusMessage = "Reset engine reference to $initialYtdlpVersion"
                                },
                                modifier = Modifier.weight(1f)
                            ) {
                                Text("Initial")
                            }
                        }
                        Text("Bundled FFmpeg & aria2c: Active offline", style = MaterialTheme.typography.bodySmall)
                        Text("Engine status: ${if (OmniApp.engineReady) "Ready" else OmniApp.initError ?: "Initializing"}", style = MaterialTheme.typography.bodySmall)
                    }
                },
                confirmButton = {
                    TextButton(onClick = { showSettings = false }) { Text("Done") }
                }
            )
        }
    }
}

@Composable
fun GrabTab(
    grabMode: Int,
    onModeChange: (Int) -> Unit,
    urlInput: String,
    onUrlChange: (String) -> Unit,
    pickedName: String,
    onPickFile: () -> Unit,
    selectedFormat: String,
    onFormatChange: (String) -> Unit,
    audioBitrate: String,
    onBitrateChange: (String) -> Unit,
    showAdvanced: Boolean,
    onToggleAdvanced: () -> Unit,
    filenameTemplate: String,
    onTemplateChange: (String) -> Unit,
    trimStart: String,
    onTrimStartChange: (String) -> Unit,
    trimEnd: String,
    onTrimEndChange: (String) -> Unit,
    customFfmpegArgs: String,
    onCustomFfmpegChange: (String) -> Unit,
    sponsorBlock: Boolean,
    onSponsorBlockChange: (Boolean) -> Unit,
    embedMetadata: Boolean,
    onEmbedMetadataChange: (Boolean) -> Unit,
    embedThumbnail: Boolean,
    onEmbedThumbnailChange: (Boolean) -> Unit,
    useAria2c: Boolean,
    onUseAria2cChange: (Boolean) -> Unit,
    statusMessage: String?,
    onSubmit: () -> Unit
) {
    val formats = listOf("mp4", "mkv", "webm", "mp3", "m4a", "flac", "opus", "wav", "gif")
    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        SingleChoiceSegmentedButtonRow(modifier = Modifier.fillMaxWidth()) {
            SegmentedButton(selected = grabMode == 0, onClick = { onModeChange(0) }, shape = RoundedCornerShape(topStart = 12.dp, bottomStart = 12.dp)) {
                Text("Paste URL")
            }
            SegmentedButton(selected = grabMode == 1, onClick = { onModeChange(1) }, shape = RoundedCornerShape(topEnd = 12.dp, bottomEnd = 12.dp)) {
                Text("Convert File")
            }
        }

        if (grabMode == 0) {
            OutlinedTextField(
                value = urlInput,
                onValueChange = onUrlChange,
                label = { Text("YouTube, Rumble, BitChute, Facebook, TikTok...") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
                supportingText = if (urlInput.isNotBlank()) {
                    { Text("Detected: ${DownloaderEngine.detectPlatform(urlInput)}") }
                } else null
            )
        } else {
            OutlinedButton(
                onClick = onPickFile,
                modifier = Modifier.fillMaxWidth().height(56.dp),
                shape = RoundedCornerShape(12.dp)
            ) {
                Icon(Icons.Default.Add, contentDescription = null)
                Spacer(Modifier.width(8.dp))
                Text(pickedName.ifBlank { "Pick Video or Audio File" }, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
        }

        Text("Output Format", style = MaterialTheme.typography.titleSmall)
        LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            items(formats) { fmt ->
                FilterChip(
                    selected = selectedFormat == fmt,
                    onClick = { onFormatChange(fmt) },
                    label = { Text(fmt.uppercase()) }
                )
            }
        }

        if (selectedFormat in listOf("mp3", "m4a", "aac", "opus")) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf("320k", "v0", "256k", "192k").forEach { br ->
                    FilterChip(
                        selected = audioBitrate == br,
                        onClick = { onBitrateChange(br) },
                        label = { Text(br.uppercase()) }
                    )
                }
            }
        }

        TextButton(onClick = onToggleAdvanced) {
            Icon(Icons.Default.MoreVert, contentDescription = null)
            Spacer(Modifier.width(6.dp))
            Text(if (showAdvanced) "Hide FFmpeg & Power Options" else "Custom FFmpeg, Trim, SponsorBlock & Templates")
        }

        if (showAdvanced) {
            OutlinedTextField(
                value = filenameTemplate,
                onValueChange = onTemplateChange,
                label = { Text("Filename Template") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(value = trimStart, onValueChange = onTrimStartChange, label = { Text("Start (0:00)") }, modifier = Modifier.weight(1f), singleLine = true)
                OutlinedTextField(value = trimEnd, onValueChange = onTrimEndChange, label = { Text("End (0:30)") }, modifier = Modifier.weight(1f), singleLine = true)
            }
            OutlinedTextField(
                value = customFfmpegArgs,
                onValueChange = onCustomFfmpegChange,
                label = { Text("Custom FFmpeg Args") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                Text("SponsorBlock Remove")
                Switch(checked = sponsorBlock, onCheckedChange = onSponsorBlockChange)
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                Text("Embed Metadata & Cover Art")
                Switch(checked = embedMetadata && embedThumbnail, onCheckedChange = {
                    onEmbedMetadataChange(it)
                    onEmbedThumbnailChange(it)
                })
            }
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                Text("Use aria2c Accelerator")
                Switch(checked = useAria2c, onCheckedChange = onUseAria2cChange)
            }
        }

        statusMessage?.let {
            Text(it, color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.bodySmall)
        }

        Button(
            onClick = onSubmit,
            modifier = Modifier.fillMaxWidth().height(52.dp),
            shape = RoundedCornerShape(12.dp)
        ) {
            Icon(Icons.Default.PlayArrow, contentDescription = null)
            Spacer(Modifier.width(8.dp))
            Text(if (grabMode == 0) "Download ${selectedFormat.uppercase()}" else "Convert to ${selectedFormat.uppercase()}")
        }
    }
}

@Composable
fun QueueTab(
    queue: List<DownloadTaskItem>,
    onCancel: (String) -> Unit,
    onDelete: (String) -> Unit,
    onEditMetadata: (DownloadTaskItem) -> Unit,
    onOpenFile: (String) -> Unit
) {
    if (queue.isEmpty()) {
        Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Text("Queue is empty. Grab a link or convert a local file.", color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        return
    }
    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        items(queue, key = { it.id }) { item ->
            OutlinedCard(modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(item.title, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text("${item.platform} · ${item.format.uppercase()} · ${item.status} (${item.progress}%)", style = MaterialTheme.typography.bodySmall)
                    LinearProgressIndicator(progress = { item.progress / 100f }, modifier = Modifier.fillMaxWidth())
                    item.errorMessage?.let {
                        Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall)
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (item.status == "Completed" && item.outputFilePath != null) {
                            Button(onClick = { onOpenFile(item.outputFilePath) }) { Text("Open") }
                            OutlinedButton(onClick = { onEditMetadata(item) }) { Text("Metadata") }
                        } else if (item.status == "Downloading") {
                            OutlinedButton(onClick = { onCancel(item.id) }) { Text("Cancel") }
                        }
                        OutlinedButton(onClick = { onDelete(item.id) }) { Text("Remove") }
                    }
                }
            }
        }
    }
}

@Composable
fun ArchiveTab(
    subscriptions: List<ArchiveSubscription>,
    onAdd: (String, String, String) -> Unit,
    onDelete: (String) -> Unit,
    onQueueNow: (ArchiveSubscription) -> Unit
) {
    var name by remember { mutableStateOf("") }
    var url by remember { mutableStateOf("") }
    var fmt by remember { mutableStateOf("mp4") }

    Column(modifier = Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        OutlinedTextField(value = url, onValueChange = { url = it }, label = { Text("Channel or Playlist URL") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            OutlinedTextField(value = name, onValueChange = { name = it }, label = { Text("Name") }, modifier = Modifier.weight(1f), singleLine = true)
            OutlinedButton(onClick = { fmt = if (fmt == "mp4") "mp3" else "mp4" }, modifier = Modifier.height(56.dp)) {
                Text(fmt.uppercase())
            }
        }
        Button(
            onClick = {
                if (url.isNotBlank()) {
                    onAdd(name.ifBlank { DownloaderEngine.detectPlatform(url) }, url.trim(), fmt)
                    name = ""
                    url = ""
                }
            },
            modifier = Modifier.fillMaxWidth()
        ) { Text("Add Subscription") }

        if (subscriptions.isEmpty()) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text("No archived channels yet.", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        } else {
            LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                items(subscriptions, key = { it.id }) { sub ->
                    OutlinedCard(modifier = Modifier.fillMaxWidth()) {
                        Row(modifier = Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(sub.name, fontWeight = FontWeight.SemiBold)
                                Text("${sub.format.uppercase()} · ${sub.url}", style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                            }
                            TextButton(onClick = { onQueueNow(sub) }) { Text("Grab") }
                            IconButton(onClick = { onDelete(sub.id) }) { Icon(Icons.Default.Delete, contentDescription = "Delete") }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun TerminalTab(
    context: android.content.Context,
    cookieText: String,
    onSaveCookies: (String) -> Unit
) {
    val scope = rememberCoroutineScope()
    var cmd by remember { mutableStateOf("ffmpeg -version") }
    var output by remember { mutableStateOf("Ready. Run offline ffmpeg, yt-dlp, or aria2c inspection.") }
    var localCookies by remember { mutableStateOf(cookieText) }

    Column(
        modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Text("Offline Engine Terminal", style = MaterialTheme.typography.titleMedium)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            OutlinedTextField(value = cmd, onValueChange = { cmd = it }, modifier = Modifier.weight(1f), singleLine = true)
            Button(onClick = {
                scope.launch(Dispatchers.IO) {
                    output = runCatching { DownloaderEngine.runBinaryCommand(context, cmd) }
                        .getOrElse { it.message ?: "Command failed" }
                }
            }) { Text("Run") }
        }
        Surface(color = Color(0xFF0A0A0A), shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth()) {
            Text(
                text = output,
                color = Color(0xFF6EE7B7),
                fontFamily = FontFamily.Monospace,
                style = MaterialTheme.typography.bodySmall,
                modifier = Modifier.padding(12.dp)
            )
        }
        HorizontalDivider()
        Text("Netscape cookies.txt (On-Device)", style = MaterialTheme.typography.titleSmall)
        OutlinedTextField(
            value = localCookies,
            onValueChange = { localCookies = it },
            minLines = 3,
            maxLines = 6,
            modifier = Modifier.fillMaxWidth(),
            placeholder = { Text("# Netscape HTTP Cookie File...") }
        )
        Button(onClick = { onSaveCookies(localCookies) }) { Text("Save Cookies") }
    }
}
