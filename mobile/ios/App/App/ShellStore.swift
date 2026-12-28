import Foundation

/// What this phone remembers outside the web page: the studio, recent studios, the lock,
/// and a link waiting to be opened. Nothing here is secret.
final class ShellStore {
    static let shared = ShellStore()
    static let openURLNotification = Notification.Name("RyozanOpenURL")

    struct Studio: Codable, Equatable {
        let origin: String
        let name: String
    }

    private enum Key {
        static let studio = "ryozan.studio"
        static let recent = "ryozan.recentStudios"
        static let lock = "ryozan.lockEnabled"
    }

    private static let recentLimit = 5
    private let defaults = UserDefaults.standard

    /// Handed to the page once.
    var pendingURL: URL?

    var studio: Studio? {
        get { read(Key.studio) }
        set { write(newValue, Key.studio) }
    }

    var recentStudios: [Studio] {
        get { read(Key.recent) ?? [] }
        set { write(newValue, Key.recent) }
    }

    var lockEnabled: Bool {
        get { defaults.bool(forKey: Key.lock) }
        set { defaults.set(newValue, forKey: Key.lock) }
    }

    func save(_ studio: Studio) {
        self.studio = studio
        recentStudios = Array(([studio] + recentStudios.filter { $0.origin != studio.origin }).prefix(Self.recentLimit))
    }

    func open(_ url: URL) {
        pendingURL = url
        NotificationCenter.default.post(name: Self.openURLNotification, object: nil)
    }

    private func read<T: Decodable>(_ key: String) -> T? {
        defaults.data(forKey: key).flatMap { try? JSONDecoder().decode(T.self, from: $0) }
    }

    private func write<T: Encodable>(_ value: T?, _ key: String) {
        guard let value, let data = try? JSONEncoder().encode(value) else {
            defaults.removeObject(forKey: key)
            return
        }
        defaults.set(data, forKey: key)
    }
}
