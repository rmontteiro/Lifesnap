package com.lifesnapmobile.share

import android.content.ClipData
import android.content.ClipboardManager
import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import android.provider.Settings
import android.util.Base64
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager
import com.lifesnapmobile.R
import java.io.ByteArrayOutputStream
import java.security.MessageDigest

/** What another app sent through "Compartilhar", kept until the screen asks for it. */
object SharedInbox {
  private var intent: Intent? = null

  @Synchronized
  fun offer(incoming: Intent?) {
    if (incoming == null) return
    if (incoming.action != Intent.ACTION_SEND && incoming.action != Intent.ACTION_SEND_MULTIPLE) return
    // Opened again from the list of recent apps: that share was already handled.
    if (incoming.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY != 0) return
    intent = incoming
  }

  @Synchronized
  fun take(): Intent? = intent.also { intent = null }
}

class LifeSnapShareModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "LifeSnapShare"

  /** Resolves null when nothing was shared. Only the first item is read. */
  @ReactMethod
  fun take(promise: Promise) {
    val intent = SharedInbox.take() ?: return promise.resolve(null)
    Thread {
      try {
        promise.resolve(read(context, intent))
      } catch (e: TooLarge) {
        promise.reject("too-large", context.getString(R.string.share_too_large))
      } catch (e: Exception) {
        promise.reject("unreadable", context.getString(R.string.share_unreadable))
      }
    }.start()
  }

  /**
   * SHA-256 of the identifier Android gives this app on this phone. It survives reinstalling, and
   * only the hash leaves the module: it is used to count the free readings per phone.
   */
  @ReactMethod
  fun deviceHash(promise: Promise) {
    val id = Settings.Secure.getString(context.contentResolver, Settings.Secure.ANDROID_ID)
    if (id.isNullOrEmpty()) return promise.resolve(null)
    val digest = MessageDigest.getInstance("SHA-256").digest("lifesnap:$id".toByteArray())
    promise.resolve(digest.joinToString("") { "%02x".format(it.toInt() and 0xff) })
  }

  /** The build number, which goes up with every update. */
  @ReactMethod
  fun version(promise: Promise) {
    @Suppress("DEPRECATION")
    val code = context.packageManager.getPackageInfo(context.packageName, 0).versionCode
    promise.resolve(code.toString())
  }

  /** Puts a boleto number on the clipboard, to be pasted in the bank app. */
  @ReactMethod
  fun copy(text: String, promise: Promise) {
    val clipboard = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
    clipboard.setPrimaryClip(ClipData.newPlainText("LifeSnap", text))
    promise.resolve(null)
  }

  private class TooLarge : Exception()

  @Suppress("DEPRECATION")
  private fun read(context: Context, intent: Intent) = Arguments.createMap().apply {
    val uris: List<Uri> =
      if (intent.action == Intent.ACTION_SEND_MULTIPLE) intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM).orEmpty()
      else listOfNotNull(intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM))
    val uri = uris.firstOrNull()
    putInt("others", maxOf(uris.size - 1, 0))
    if (uri == null) {
      putString("text", intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString().orEmpty())
    } else {
      // Another app chooses this address: only shared content, never a path into LifeSnap itself.
      require(uri.scheme == ContentResolver.SCHEME_CONTENT && uri.authority?.startsWith(context.packageName) != true)
      val resolver = context.contentResolver
      putString("mimeType", resolver.getType(uri) ?: intent.type)
      resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use {
        if (it.moveToFirst()) putString("name", it.getString(0))
      }
      val bytes = ByteArrayOutputStream()
      resolver.openInputStream(uri)!!.use { input ->
        val buffer = ByteArray(64 * 1024)
        while (true) {
          val count = input.read(buffer)
          if (count < 0) break
          bytes.write(buffer, 0, count)
          if (bytes.size() > MAX_BYTES) throw TooLarge()
        }
      }
      putString("base64", Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP))
    }
  }

  private companion object {
    /** Same limit as the capture screens and the server. */
    const val MAX_BYTES = 7 * 1024 * 1024
  }
}

class LifeSnapSharePackage : ReactPackage {
  @Deprecated("Deprecated in Java")
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> = listOf(LifeSnapShareModule(reactContext))

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}
