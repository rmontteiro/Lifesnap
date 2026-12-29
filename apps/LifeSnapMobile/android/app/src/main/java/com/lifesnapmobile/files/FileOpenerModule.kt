package com.lifesnapmobile.files

import android.content.Intent
import androidx.core.content.FileProvider
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.uimanager.ViewManager
import java.io.File

/** Its own class, so it does not clash with the FileProvider of another library. */
class AttachmentProvider : FileProvider()

/** Opens an attachment (inside files/anexos only) in the app of the phone that knows its type. */
class FileOpenerModule(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
  override fun getName() = "FileOpener"

  @ReactMethod
  fun open(path: String, mime: String, name: String, promise: Promise) {
    try {
      val uri = FileProvider.getUriForFile(context, context.packageName + ".anexos", File(path), name)
      val view = Intent(Intent.ACTION_VIEW)
        .setDataAndType(uri, mime)
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(view)
      promise.resolve(null)
    } catch (e: Exception) {
      promise.reject("open-failed", e)
    }
  }
}

class FileOpenerPackage : ReactPackage {
  @Deprecated("Deprecated in Java")
  override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> = listOf(FileOpenerModule(reactContext))

  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}
