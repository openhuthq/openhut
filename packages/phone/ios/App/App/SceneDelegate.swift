import UIKit
import Capacitor
import WebKit
import AVFoundation

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        window?.rootViewController = AppViewController()
        window?.makeKeyAndVisible()

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}

class AppViewController: CAPBridgeViewController {
    private let guardian = NavigationGuard()

    override func viewDidLoad() {
        super.viewDidLoad()
        guard let webView else { return }
        guardian.inner = webView.navigationDelegate
        guardian.onUnreachable = { [weak webView] host in
            var welcome = URLComponents(string: "capacitor://localhost/")
            welcome?.queryItems = [URLQueryItem(name: "scan", value: nil), URLQueryItem(name: "unreachable", value: host)]
            if let url = welcome?.url { webView?.load(URLRequest(url: url)) }
        }
        guardian.onLoaded = { [weak self] in DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { self?.cameraCheck() } }
        webView.navigationDelegate = guardian
        if let instance = UserDefaults.standard.string(forKey: "CapacitorStorage.instance"), let url = URL(string: instance + "/") {
            webView.load(URLRequest(url: url))
        }
    }

    override func capacitorDidLoad() {
        guard let webView else { return }
        webView.isOpaque = false
        webView.backgroundColor = .clear
        webView.scrollView.backgroundColor = .clear
        view.backgroundColor = UIColor { $0.userInterfaceStyle == .dark ? UIColor(red: 0.11, green: 0.114, blue: 0.11, alpha: 1) : UIColor(red: 0.969, green: 0.969, blue: 0.969, alpha: 1) }
        if #available(iOS 26.0, *) {
            webView.scrollView.topEdgeEffect.isHidden = true
            webView.scrollView.bottomEdgeEffect.isHidden = true
        }
        NotificationCenter.default.addObserver(self, selector: #selector(cameraCheck), name: UIApplication.didBecomeActiveNotification, object: nil)
    }

    @objc private func cameraCheck() {
        let status = AVCaptureDevice.authorizationStatus(for: .video)
        let word = status == .authorized ? "allowed" : status == .notDetermined ? "unasked" : "denied"
        webView?.evaluateJavaScript("window.dispatchEvent(new CustomEvent('openhut:camera', { detail: '\(word)' }))")
    }
}

final class NavigationGuard: NSObject, WKNavigationDelegate {
    weak var inner: WKNavigationDelegate?
    var onUnreachable: ((String) -> Void)?
    var onLoaded: (() -> Void)?

    override func responds(to selector: Selector!) -> Bool {
        super.responds(to: selector) || (inner?.responds(to: selector) ?? false)
    }

    override func forwardingTarget(for selector: Selector!) -> Any? {
        inner
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        inner?.webView?(webView, didFinish: navigation)
        onLoaded?()
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        inner?.webView?(webView, didFailProvisionalNavigation: navigation, withError: error)
        unreachable(error: error)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        inner?.webView?(webView, didFail: navigation, withError: error)
        unreachable(error: error)
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationResponse: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        if navigationResponse.isForMainFrame, let response = navigationResponse.response as? HTTPURLResponse, response.statusCode >= 500, let url = response.url, url.scheme != "capacitor", let host = NavigationGuard.place(url) {
            decisionHandler(.cancel)
            onUnreachable?(host)
            return
        }
        decisionHandler(.allow)
    }

    private func unreachable(error: Error) {
        let failure = error as NSError
        if failure.domain == NSURLErrorDomain && failure.code == NSURLErrorCancelled { return }
        if failure.domain == "WebKitErrorDomain" && failure.code == 102 { return }
        guard let url = failure.userInfo[NSURLErrorFailingURLErrorKey] as? URL, url.scheme != "capacitor", let host = NavigationGuard.place(url) else { return }
        onUnreachable?(host)
    }

    static func place(_ url: URL) -> String? {
        guard let host = url.host else { return nil }
        return url.port.map { "\(host):\($0)" } ?? host
    }
}
