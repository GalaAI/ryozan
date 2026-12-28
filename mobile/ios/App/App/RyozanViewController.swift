import Capacitor
import UIKit

/// The page that carries the portal, with Ryozan's own phone features attached.
class RyozanViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(RyozanShellPlugin())
        webView?.allowsBackForwardNavigationGestures = true
        webView?.scrollView.bounces = false
    }
}
