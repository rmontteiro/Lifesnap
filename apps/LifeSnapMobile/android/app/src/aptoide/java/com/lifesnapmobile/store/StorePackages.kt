package com.lifesnapmobile.store

import com.aptoide.sdk.billing.AptoideBillingClient
import com.aptoide.sdk.billing.AptoideBillingClient.BillingResponseCode
import com.aptoide.sdk.billing.AptoideBillingClient.ProductType
import com.aptoide.sdk.billing.BillingFlowParams
import com.aptoide.sdk.billing.BillingResult
import com.aptoide.sdk.billing.ProductDetails
import com.aptoide.sdk.billing.ProductDetailsResponseListener
import com.aptoide.sdk.billing.Purchase
import com.aptoide.sdk.billing.PurchasesResponseListener
import com.aptoide.sdk.billing.PurchasesUpdatedListener
import com.aptoide.sdk.billing.QueryProductDetailsParams
import com.aptoide.sdk.billing.QueryPurchasesParams
import com.aptoide.sdk.billing.listeners.AptoideBillingClientStateListener
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableArray
import com.facebook.react.bridge.WritableArray
import com.facebook.react.uimanager.ViewManager
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicBoolean

/** Aptoide edition: its own billing, used by src/billing/aptoideStore.ts. */
fun storePackages(): List<ReactPackage> = listOf(AptoideBillingPackage())

class AptoideBillingPackage : ReactPackage {
  override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> = listOf(AptoideBillingModule(context))
  override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}

/** Only one-time products: Aptoide has not released subscriptions yet. The server consumes the purchases. */
class AptoideBillingModule(private val context: ReactApplicationContext) :
  ReactContextBaseJavaModule(context), PurchasesUpdatedListener {
  private var client: AptoideBillingClient? = null
  private val products = ConcurrentHashMap<String, ProductDetails>()

  override fun getName() = "LifeSnapAptoideBilling"

  @ReactMethod
  fun connect(publicKey: String, promise: Promise) {
    val once = AtomicBoolean(false)
    try {
      val current = client ?: AptoideBillingClient.newBuilder(context.applicationContext)
        .setListener(this)
        .setPublicKey(publicKey)
        .build()
        .also { client = it }
      if (current.isReady) return promise.resolve(true)
      current.startConnection(object : AptoideBillingClientStateListener {
        override fun onBillingSetupFinished(result: BillingResult) {
          if (!once.compareAndSet(false, true)) return
          if (result.responseCode == BillingResponseCode.OK) promise.resolve(true) else fail(promise, result)
        }

        override fun onBillingServiceDisconnected() {
          if (once.compareAndSet(false, true)) promise.reject("disconnected", "Aptoide billing disconnected")
        }
      })
    } catch (e: Exception) {
      if (once.compareAndSet(false, true)) promise.reject("unavailable", e)
    }
  }

  @ReactMethod
  fun getProducts(ids: ReadableArray, promise: Promise) {
    val ready = readyClient(promise) ?: return
    val wanted = (0 until ids.size()).mapNotNull { ids.getString(it) }.map {
      QueryProductDetailsParams.Product.newBuilder().setProductId(it).setProductType(ProductType.INAPP).build()
    }
    ready.queryProductDetailsAsync(
      QueryProductDetailsParams.newBuilder().setProductList(wanted).build(),
      ProductDetailsResponseListener { result, details ->
        if (result.responseCode != BillingResponseCode.OK) {
          fail(promise, result)
        } else {
          val list = Arguments.createArray()
          for (product in details.productDetailsList) {
            val price = product.oneTimePurchaseOfferDetails?.formattedPrice ?: continue
            products[product.productId] = product
            list.pushMap(Arguments.createMap().apply {
              putString("id", product.productId)
              putString("title", product.title)
              putString("displayPrice", price)
            })
          }
          promise.resolve(list)
        }
      },
    )
  }

  /** Resolves when the payment window opens; the result comes in the "LifeSnapAptoidePurchase" event. */
  @ReactMethod
  fun buy(id: String, promise: Promise) {
    val ready = readyClient(promise) ?: return
    val product = products[id] ?: return promise.reject("unknown-product", "Product not loaded")
    val activity = context.currentActivity ?: return promise.reject("no-activity", "App is not open")
    val item = BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(product).build()
    val result = ready.launchBillingFlow(activity, BillingFlowParams.newBuilder().setProductDetailsParamsList(listOf(item)).build())
    if (result.responseCode == BillingResponseCode.OK) promise.resolve(true) else fail(promise, result)
  }

  /** Purchases that were paid and not consumed yet. */
  @ReactMethod
  fun getPurchases(promise: Promise) {
    val ready = readyClient(promise) ?: return
    ready.queryPurchasesAsync(
      QueryPurchasesParams.newBuilder().setProductType(ProductType.INAPP).build(),
      PurchasesResponseListener { result, purchases ->
        if (result.responseCode == BillingResponseCode.OK) promise.resolve(toArray(purchases)) else fail(promise, result)
      },
    )
  }

  override fun onPurchasesUpdated(result: BillingResult, purchases: List<Purchase>?) {
    context.emitDeviceEvent("LifeSnapAptoidePurchase", Arguments.createMap().apply {
      putInt("code", result.responseCode)
      putString("message", result.debugMessage)
      putArray("purchases", toArray(purchases ?: emptyList()))
    })
  }

  // Required by NativeEventEmitter-style listeners.
  @ReactMethod fun addListener(name: String) = Unit
  @ReactMethod fun removeListeners(count: Double) = Unit

  override fun invalidate() {
    client?.endConnection()
    client = null
    super.invalidate()
  }

  private fun readyClient(promise: Promise): AptoideBillingClient? {
    val current = client?.takeIf { it.isReady }
    if (current == null) promise.reject("not-connected", "Aptoide billing is not connected")
    return current
  }

  private fun fail(promise: Promise, result: BillingResult) = promise.reject(result.responseCode.toString(), result.debugMessage)

  private fun toArray(purchases: List<Purchase>): WritableArray = Arguments.createArray().apply {
    for (purchase in purchases) {
      val id = purchase.products.firstOrNull() ?: continue
      pushMap(Arguments.createMap().apply {
        putString("productId", id)
        putString("purchaseToken", purchase.purchaseToken)
        putString("purchaseState", if (purchase.purchaseState == 0) "purchased" else "canceled")
      })
    }
  }
}
