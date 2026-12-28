import LocalAuthentication
import UIKit

/// Covers the app until Face ID, Touch ID or the passcode opens it, when the person turned that on.
/// The cover also hides client details in the app switcher.
final class AppLock {
    private let coverWindow: UIWindow
    private let coverController = LockViewController()
    private var locked = false
    private var asking = false

    init(scene: UIWindowScene) {
        coverWindow = UIWindow(windowScene: scene)
        coverWindow.windowLevel = .alert + 1
        coverWindow.rootViewController = coverController
        coverWindow.isHidden = true
        coverController.onUnlock = { [weak self] in self?.ask() }
    }

    func lockIfEnabled() {
        guard ShellStore.shared.lockEnabled else { return }
        locked = true
        cover()
    }

    func cover() {
        // Face ID itself makes the app inactive for a moment; the cover is already up then.
        guard ShellStore.shared.lockEnabled, !asking else { return }
        coverController.showsButton = false
        coverWindow.isHidden = false
    }

    func uncoverOrAsk() {
        guard !asking else { return }
        if locked { ask() } else { coverWindow.isHidden = true }
    }

    private func ask() {
        guard !asking else { return }
        asking = true
        Self.authenticate(reason: "Open Ryozan") { [weak self] passed in
            guard let self else { return }
            asking = false
            if passed {
                locked = false
                coverWindow.isHidden = true
            } else {
                coverController.showsButton = true
            }
        }
    }

    /// Asks the phone. A phone whose passcode was removed has nothing to ask, so it opens.
    static func authenticate(reason: String, completion: @escaping (Bool) -> Void) {
        let context = LAContext()
        guard context.canEvaluatePolicy(.deviceOwnerAuthentication, error: nil) else {
            completion(true)
            return
        }
        context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason) { passed, _ in
            DispatchQueue.main.async { completion(passed) }
        }
    }

    static var kind: String {
        let context = LAContext()
        if context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil) {
            return context.biometryType == .touchID ? "touchID" : "faceID"
        }
        return context.canEvaluatePolicy(.deviceOwnerAuthentication, error: nil) ? "passcode" : "none"
    }
}

private final class LockViewController: UIViewController {
    var onUnlock: (() -> Void)?
    var showsButton = false {
        didSet { button.isHidden = !showsButton }
    }

    private let button = UIButton(configuration: .tinted())

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = UIColor(named: "Ground")
        let seal = UIImageView(image: UIImage(named: "Seal"))
        seal.contentMode = .scaleAspectFit
        button.setTitle("Unlock", for: .normal)
        button.tintColor = .white
        button.isHidden = !showsButton
        button.addAction(UIAction { [weak self] _ in self?.onUnlock?() }, for: .touchUpInside)
        for item in [seal, button] {
            item.translatesAutoresizingMaskIntoConstraints = false
            view.addSubview(item)
        }
        NSLayoutConstraint.activate([
            seal.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            seal.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            seal.widthAnchor.constraint(equalToConstant: 96),
            seal.heightAnchor.constraint(equalToConstant: 96),
            button.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            button.topAnchor.constraint(equalTo: seal.bottomAnchor, constant: 32),
        ])
    }
}
