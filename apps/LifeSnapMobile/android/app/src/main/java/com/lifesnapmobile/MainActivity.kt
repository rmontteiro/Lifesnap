package com.lifesnapmobile

import android.content.Intent
import android.os.Bundle
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultReactActivityDelegate
import com.lifesnapmobile.share.SharedInbox

class MainActivity : ReactActivity() {

  override fun onCreate(savedInstanceState: Bundle?) {
    // Before super: React starts there, and it asks for what was shared as soon as it is ready.
    if (savedInstanceState == null) SharedInbox.offer(intent)
    super.onCreate(savedInstanceState)
  }

  /** The app was already open when something was shared with it (launchMode singleTask). */
  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    SharedInbox.offer(intent)
  }

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "LifeSnapMobile"

  /**
   * Returns the instance of the [ReactActivityDelegate].
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate =
      DefaultReactActivityDelegate(this, mainComponentName)
}
