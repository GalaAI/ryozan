import Capacitor
import UIKit

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?
    private var lock: AppLock?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        // A link that started the app waits here until the page asks for it.
        ShellStore.shared.pendingURL = connectionOptions.userActivities.compactMap(\.webpageURL).first

        let window = UIWindow(windowScene: windowScene)
        window.rootViewController = RyozanViewController()
        window.makeKeyAndVisible()
        self.window = window

        lock = AppLock(scene: windowScene)
        lock?.lockIfEnabled()
        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        guard userActivity.activityType == NSUserActivityTypeBrowsingWeb, let url = userActivity.webpageURL else { return }
        ShellStore.shared.open(url)
    }

    func sceneWillResignActive(_ scene: UIScene) {
        lock?.cover()
    }

    func sceneDidEnterBackground(_ scene: UIScene) {
        lock?.lockIfEnabled()
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        lock?.uncoverOrAsk()
    }
}
