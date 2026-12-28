import Capacitor
import UIKit
import UserNotifications

/// The Swift half of app/src/native/bridge.ts. Method names and answers match it.
@objc(RyozanShellPlugin)
public class RyozanShellPlugin: CAPPlugin, CAPBridgedPlugin, NotificationHandlerProtocol {
    public let identifier = "RyozanShellPlugin"
    public let jsName = "RyozanShell"
    public let pluginMethods: [CAPPluginMethod] = [
        "getState", "saveStudio", "leaveStudio", "setLock",
        "pushPermission", "registerPush", "unregisterPush", "clearBadge",
    ].map { CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise) }

    private let store = ShellStore.shared
    private var waitingForToken: [CAPPluginCall] = []

    override public func load() {
        bridge?.notificationRouter.pushNotificationHandler = self
        let center = NotificationCenter.default
        center.addObserver(self, selector: #selector(openURL), name: ShellStore.openURLNotification, object: nil)
        center.addObserver(self, selector: #selector(gotToken), name: .capacitorDidRegisterForRemoteNotifications, object: nil)
        center.addObserver(self, selector: #selector(tokenFailed), name: .capacitorDidFailToRegisterForRemoteNotifications, object: nil)
    }

    // MARK: Studio and lock

    @objc func getState(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [store] in
            let url = store.pendingURL
            store.pendingURL = nil
            call.resolve([
                "studio": store.studio.map(Self.json) ?? NSNull(),
                "recentStudios": store.recentStudios.map(Self.json),
                "lockEnabled": store.lockEnabled,
                "lockKind": AppLock.kind,
                "launchUrl": url?.absoluteString ?? NSNull(),
                "appVersion": Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "",
            ])
        }
    }

    @objc func saveStudio(_ call: CAPPluginCall) {
        guard let origin = call.getString("origin"), let name = call.getString("name"),
              let url = URL(string: origin), url.scheme == "https", url.host != nil else {
            call.reject("That studio address can't be saved.")
            return
        }
        store.save(.init(origin: origin, name: name))
        call.resolve()
    }

    @objc func leaveStudio(_ call: CAPPluginCall) {
        store.studio = nil
        call.resolve()
    }

    @objc func setLock(_ call: CAPPluginCall) {
        let enabled = call.getBool("enabled") ?? false
        DispatchQueue.main.async { [store] in
            AppLock.authenticate(reason: enabled ? "Turn on the lock" : "Turn off the lock") { passed in
                guard passed else {
                    call.reject("The lock didn't change.")
                    return
                }
                store.lockEnabled = enabled
                call.resolve(["lockEnabled": enabled])
            }
        }
    }

    @objc private func openURL() {
        bridge?.triggerWindowJSEvent(eventName: "ryozanOpenUrl")
    }

    // MARK: Notifications

    @objc func pushPermission(_ call: CAPPluginCall) {
        UNUserNotificationCenter.current().getNotificationSettings { settings in
            let permission: String
            switch settings.authorizationStatus {
            case .authorized, .provisional, .ephemeral: permission = "granted"
            case .denied: permission = "denied"
            default: permission = "default"
            }
            call.resolve(["permission": permission])
        }
    }

    @objc func registerPush(_ call: CAPPluginCall) {
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .badge, .sound]) { [weak self] allowed, _ in
            DispatchQueue.main.async {
                guard let self, allowed else {
                    // PushOptIn.tsx looks for the word "denied".
                    call.reject("Notification permission denied")
                    return
                }
                self.waitingForToken.append(call)
                UIApplication.shared.registerForRemoteNotifications()
            }
        }
    }

    @objc func unregisterPush(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            UIApplication.shared.unregisterForRemoteNotifications()
            call.resolve()
        }
    }

    @objc func clearBadge(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            UIApplication.shared.applicationIconBadgeNumber = 0
            call.resolve()
        }
    }

    @objc private func gotToken(_ notification: Notification) {
        guard let data = notification.object as? Data else { return }
        let token = data.map { String(format: "%02x", $0) }.joined()
        answerWaiting { $0.resolve(["token": token]) }
    }

    @objc private func tokenFailed(_ notification: Notification) {
        answerWaiting { $0.reject("Apple didn't set up notifications for this phone. Try again later.") }
    }

    private func answerWaiting(_ answer: (CAPPluginCall) -> Void) {
        let calls = waitingForToken
        waitingForToken = []
        calls.forEach(answer)
    }

    public func willPresent(notification: UNNotification) -> UNNotificationPresentationOptions {
        [.banner, .list, .sound]
    }

    /// Tapping a notification opens its page in the current studio. The payload only ever names a path.
    public func didReceive(response: UNNotificationResponse) {
        guard let path = response.notification.request.content.userInfo["url"] as? String,
              path.hasPrefix("/"), !path.hasPrefix("//"),
              let origin = store.studio?.origin, let url = URL(string: origin + path) else { return }
        store.open(url)
    }

    private static func json(_ studio: ShellStore.Studio) -> [String: Any] {
        ["origin": studio.origin, "name": studio.name]
    }
}
