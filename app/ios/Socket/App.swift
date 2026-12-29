import UIKit

@main
final class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(
        _ application: UIApplication,
        didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
    ) -> Bool {
        true
    }
}

final class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let scene = scene as? UIWindowScene else { return }
        let window = UIWindow(windowScene: scene)
        window.rootViewController = ShellController()
        window.makeKeyAndVisible()
        self.window = window
    }
}

/// The engine of this build. The Blink build has its own (see Blink/BlinkEngine.swift).
@MainActor
func makeEngine(presenter: Presenter) -> Engine {
    WebKitEngine(presenter: presenter)
}
