// The iPhone side of the two native modules the app already has on Android
// (LifeSnapShareModule.kt and FileOpenerModule.kt).
#import <CommonCrypto/CommonDigest.h>
#import <QuickLook/QuickLook.h>
#import <React/RCTBridgeModule.h>
#import <Security/Security.h>
#import <UIKit/UIKit.h>

@interface LifeSnapShare : NSObject <RCTBridgeModule>
@end

@implementation LifeSnapShare

RCT_EXPORT_MODULE(LifeSnapShare)

+ (BOOL)requiresMainQueueSetup { return NO; }

// Receiving from other apps needs a share extension, which does not exist yet.
RCT_EXPORT_METHOD(take:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
{
  resolve(nil);
}

// A random id kept in the Keychain, which survives reinstalling the app. Only its hash leaves the
// phone, to count the free readings per phone.
RCT_EXPORT_METHOD(deviceHash:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
{
  NSDictionary *item = @{
    (__bridge id)kSecClass : (__bridge id)kSecClassGenericPassword,
    (__bridge id)kSecAttrService : @"lifesnap.device",
    (__bridge id)kSecAttrAccount : @"id",
  };
  NSMutableDictionary *query = [item mutableCopy];
  query[(__bridge id)kSecReturnData] = @YES;
  CFTypeRef found = NULL;
  OSStatus status = SecItemCopyMatching((__bridge CFDictionaryRef)query, &found);
  NSData *data = nil;
  if (status == errSecSuccess) {
    data = (__bridge_transfer NSData *)found;
  } else if (status == errSecItemNotFound) {
    data = [[NSUUID UUID].UUIDString dataUsingEncoding:NSUTF8StringEncoding];
    NSMutableDictionary *add = [item mutableCopy];
    add[(__bridge id)kSecValueData] = data;
    add[(__bridge id)kSecAttrAccessible] = (__bridge id)kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly;
    if (SecItemAdd((__bridge CFDictionaryRef)add, NULL) != errSecSuccess) data = nil;
  }
  if (data == nil) {
    resolve(nil);
    return;
  }
  unsigned char digest[CC_SHA256_DIGEST_LENGTH];
  CC_SHA256(data.bytes, (CC_LONG)data.length, digest);
  NSMutableString *hex = [NSMutableString stringWithCapacity:CC_SHA256_DIGEST_LENGTH * 2];
  for (int i = 0; i < CC_SHA256_DIGEST_LENGTH; i++) [hex appendFormat:@"%02x", digest[i]];
  resolve(hex);
}

// The build number, which goes up with every update.
RCT_EXPORT_METHOD(version:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
{
  resolve([NSBundle.mainBundle objectForInfoDictionaryKey:@"CFBundleVersion"]);
}

RCT_EXPORT_METHOD(copy:(NSString *)text resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
{
  dispatch_async(dispatch_get_main_queue(), ^{
    UIPasteboard.generalPasteboard.string = text;
    resolve(nil);
  });
}

@end

@interface FileOpener : NSObject <RCTBridgeModule, QLPreviewControllerDataSource>
@property (nonatomic, strong) NSURL *file;
@end

@implementation FileOpener

RCT_EXPORT_MODULE(FileOpener)

+ (BOOL)requiresMainQueueSetup { return NO; }

// Attachments are stored by id, without extension, so Quick Look gets a copy with the real name.
RCT_EXPORT_METHOD(open:(NSString *)path mime:(NSString *)mime name:(NSString *)name
                  resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject)
{
  dispatch_async(dispatch_get_main_queue(), ^{
    NSString *safe = name.lastPathComponent.length ? name.lastPathComponent : @"file";
    NSURL *copy = [NSURL fileURLWithPath:[NSTemporaryDirectory() stringByAppendingPathComponent:safe]];
    [NSFileManager.defaultManager removeItemAtURL:copy error:nil];
    NSError *error = nil;
    if (![NSFileManager.defaultManager copyItemAtURL:[NSURL fileURLWithPath:path] toURL:copy error:&error] ||
        ![QLPreviewController canPreviewItem:copy]) {
      reject(@"no-app", @"This type of file cannot be shown.", error);
      return;
    }
    UIViewController *top = nil;
    for (UIScene *scene in UIApplication.sharedApplication.connectedScenes) {
      if (![scene isKindOfClass:UIWindowScene.class]) continue;
      for (UIWindow *window in ((UIWindowScene *)scene).windows) {
        if (window.isKeyWindow) top = window.rootViewController;
      }
    }
    while (top.presentedViewController) top = top.presentedViewController;
    if (top == nil) {
      reject(@"no-window", @"No window to show the file.", nil);
      return;
    }
    self.file = copy;
    QLPreviewController *preview = [QLPreviewController new];
    preview.dataSource = self;
    [top presentViewController:preview animated:YES completion:nil];
    resolve(nil);
  });
}

- (NSInteger)numberOfPreviewItemsInPreviewController:(QLPreviewController *)controller
{
  return 1;
}

- (id<QLPreviewItem>)previewController:(QLPreviewController *)controller previewItemAtIndex:(NSInteger)index
{
  return self.file;
}

@end
