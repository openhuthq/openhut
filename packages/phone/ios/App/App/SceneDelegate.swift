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
        signing(connectionOptions.urlContexts)

        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        signing(URLContexts)
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }

    private func signing(_ contexts: Set<UIOpenURLContext>) {
        guard contexts.contains(where: { $0.url.scheme == "openhut" && $0.url.host == "sign-in" }), let window else { return }
        (window.rootViewController as? AppViewController)?.showSigning(in: window)
    }
}

class AppViewController: CAPBridgeViewController, WKScriptMessageHandler {
    private let guardian = NavigationGuard()
    private var signing: UIView?
    private var signingLabel: UILabel?
    private var signingSince = Date.distantPast
    private var tapped: (point: CGPoint, at: Date)?
    private var leavingTo: String?
    private var firstShown = false
    private var launchSpinner: UIActivityIndicatorView?
    private let watcher = TapWatcher()
    private var blocked: Bool { signing?.isUserInteractionEnabled == true || !firstShown }

    override func viewDidLoad() {
        super.viewDidLoad()
        guard let webView else { return }
        guardian.inner = webView.navigationDelegate
        guardian.onUnreachable = { [weak self, weak webView] host in
            self?.leavingTo = nil
            if let guardian = self?.guardian, host == NavigationGuard.place(NavigationGuard.launcher), !guardian.offline {
                guardian.offline = true
                if let url = guardian.bundled() { webView?.load(URLRequest(url: url)) }
                return
            }
            var welcome = URLComponents(string: "capacitor://localhost/")
            welcome?.queryItems = [URLQueryItem(name: "scan", value: nil), URLQueryItem(name: "unreachable", value: host)]
            if let url = welcome?.url { webView?.load(URLRequest(url: url)) }
        }
        guardian.onLeave = { [weak self] url in
            guard let self, self.firstShown, let window = self.view.window else { return }
            self.leavingTo = url.flatMap(NavigationGuard.place).map { "\(url?.scheme ?? ""):\($0)" }
            self.showSigning(in: window, text: "Opening…", blocking: true)
        }
        guardian.onLoaded = { [weak self] in DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) { self?.cameraCheck() } }
        webView.navigationDelegate = guardian
        if let instance = UserDefaults.standard.string(forKey: "CapacitorStorage.instance"), let url = URL(string: instance + "/") {
            webView.load(URLRequest(url: url))
        } else {
            webView.load(URLRequest(url: NavigationGuard.launcher))
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in self?.showLaunchSpinner() }
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        guard let window = view.window, watcher.view == nil else { return }
        watcher.covered = { [weak self] in self?.blocked == true }
        watcher.onTap = { [weak self] touch, beganCovered in
            guard let self, let webView = self.webView else { return }
            let covered = self.blocked
            guard covered || beganCovered else { return }
            self.tapped = (touch.location(in: webView), Date())
            NSLog("openhut-cover held a tap")
            if !covered { self.replayTapped() }
        }
        window.addGestureRecognizer(watcher)
    }

    override func buildMenu(with builder: UIMenuBuilder) {
        super.buildMenu(with: builder)
        if builder.system == .context { builder.remove(menu: .format) }
    }

    override var preferredStatusBarStyle: UIStatusBarStyle {
        traitCollection.userInterfaceStyle == .dark ? .lightContent : .darkContent
    }

    override func traitCollectionDidChange(_ previous: UITraitCollection?) {
        super.traitCollectionDidChange(previous)
        if previous?.userInterfaceStyle != traitCollection.userInterfaceStyle { setNeedsStatusBarAppearanceUpdate() }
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
        NotificationCenter.default.addObserver(forName: UserDefaults.didChangeNotification, object: nil, queue: nil) { _ in UserDefaults.standard.synchronize() }
        webView.configuration.userContentController.add(self, name: "openhut")
    }

    func showSigning(in window: UIWindow, text: String = "Signing in…", blocking: Bool = false) {
        if signing != nil {
            if text != "Opening…" { signingLabel?.text = text }
            return
        }
        window.endEditing(true)
        webView?.evaluateJavaScript("document.activeElement?.blur()")
        let cover = UIView()
        cover.backgroundColor = view.backgroundColor
        cover.translatesAutoresizingMaskIntoConstraints = false
        cover.frame = window.bounds
        cover.layer.zPosition = 1000
        cover.isUserInteractionEnabled = blocking
        let hut = UIImageView(image: UIImage(named: "Splash"))
        hut.translatesAutoresizingMaskIntoConstraints = false
        let spinner = UIActivityIndicatorView(style: .medium)
        spinner.startAnimating()
        let label = UILabel()
        label.text = text
        signingLabel = label
        label.font = .systemFont(ofSize: 17)
        label.textColor = .secondaryLabel
        let row = UIStackView(arrangedSubviews: [spinner, label])
        row.spacing = 8
        row.alignment = .center
        row.translatesAutoresizingMaskIntoConstraints = false
        cover.addSubview(hut)
        cover.addSubview(row)
        if blocking {
            let cancel = UIButton(type: .system)
            cancel.setTitle("Cancel", for: .normal)
            cancel.titleLabel?.font = .systemFont(ofSize: 17)
            cancel.isHidden = true
            cancel.translatesAutoresizingMaskIntoConstraints = false
            cancel.addTarget(self, action: #selector(cancelLoad), for: .touchUpInside)
            cover.addSubview(cancel)
            NSLayoutConstraint.activate([
                cancel.centerXAnchor.constraint(equalTo: cover.centerXAnchor),
                cancel.topAnchor.constraint(equalTo: row.bottomAnchor, constant: 24),
                cancel.heightAnchor.constraint(greaterThanOrEqualToConstant: 44),
            ])
            DispatchQueue.main.asyncAfter(deadline: .now() + 3) { [weak cancel] in cancel?.isHidden = false }
        }
        window.addSubview(cover)
        NSLayoutConstraint.activate([
            cover.topAnchor.constraint(equalTo: window.topAnchor),
            cover.bottomAnchor.constraint(equalTo: window.bottomAnchor),
            cover.leadingAnchor.constraint(equalTo: window.leadingAnchor),
            cover.trailingAnchor.constraint(equalTo: window.trailingAnchor),
            hut.centerXAnchor.constraint(equalTo: cover.centerXAnchor),
            hut.centerYAnchor.constraint(equalTo: cover.centerYAnchor),
            row.centerXAnchor.constraint(equalTo: cover.centerXAnchor),
            row.centerYAnchor.constraint(equalTo: cover.centerYAnchor, constant: 88),
        ])
        tapped = nil
        signing = cover
        signingSince = Date()
        NSLog("openhut-cover shown: %@", text)
        DispatchQueue.main.asyncAfter(deadline: .now() + 10) { [weak self] in self?.hideSigning() }
    }

    private func hideSigning() {
        let left = signing?.isUserInteractionEnabled == true ? 0 : 0.8 - Date().timeIntervalSince(signingSince)
        if left > 0 {
            DispatchQueue.main.asyncAfter(deadline: .now() + left) { [weak self] in self?.hideSigning() }
            return
        }
        if signing != nil { NSLog("openhut-cover hidden") }
        leavingTo = nil
        signing?.removeFromSuperview()
        signing = nil
        signingLabel = nil
        replayTapped()
    }

    private func replayTapped() {
        guard let tap = tapped, Date().timeIntervalSince(tap.at) < 5 else { return }
        tapped = nil
        let replay = "(() => { const x = \(tap.point.x), y = \(tap.point.y); const under = document.elementFromPoint(x, y); const target = under?.closest('button, a[href], [role=button], [role=menuitem], [role=tab]'); let tries = 0; const go = () => { const under = document.elementFromPoint(x, y); const target = under?.closest('button, a[href], [role=button], [role=menuitem], [role=tab]'); if (!under || !target) { if (++tries < 20) setTimeout(go, 100); return } const press = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, pointerType: 'touch', isPrimary: true, pointerId: 1 }; under.dispatchEvent(new PointerEvent('pointerdown', press)); under.dispatchEvent(new PointerEvent('pointerup', press)) }; go(); return 'scheduled' })()"
        webView?.evaluateJavaScript(replay) { result, _ in
            NSLog("openhut-cover replayed tap at %.0f,%.0f on %@", tap.point.x, tap.point.y, String(describing: result ?? "nothing"))
        }
    }

    @objc private func cancelLoad() {
        NSLog("openhut-cover cancelled")
        webView?.stopLoading()
        webView?.evaluateJavaScript("window.dispatchEvent(new Event('openhut:cancelled'))")
        tapped = nil
        hideSigning()
    }

    private func showLaunchSpinner() {
        guard !firstShown, launchSpinner == nil, let window = view.window else { return }
        let spinner = UIActivityIndicatorView(style: .medium)
        spinner.translatesAutoresizingMaskIntoConstraints = false
        spinner.layer.zPosition = 1001
        spinner.startAnimating()
        window.addSubview(spinner)
        NSLayoutConstraint.activate([
            spinner.centerXAnchor.constraint(equalTo: window.centerXAnchor),
            spinner.centerYAnchor.constraint(equalTo: window.centerYAnchor, constant: 88),
        ])
        launchSpinner = spinner
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        if message.body as? String == "shown" {
            let from = message.frameInfo.securityOrigin
            let page = "\(from.protocol):\(from.port == 0 ? from.host : "\(from.host):\(from.port)")"
            if let leavingTo, leavingTo != page {
                NSLog("openhut-cover kept: shown came from %@ while opening %@", page, leavingTo)
                return
            }
            leavingTo = nil
            firstShown = true
            launchSpinner?.removeFromSuperview()
            launchSpinner = nil
            hideSigning()
            return
        }
        if message.body as? String == "commit" {
            UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder), to: nil, from: nil, for: nil)
            DispatchQueue.main.async { [weak self] in self?.webView?.evaluateJavaScript("window.dispatchEvent(new Event('openhut:committed'))") }
            return
        }
        if let body = message.body as? String, body.hasPrefix("opening:"), let window = view.window {
            let parts = body.dropFirst("opening:".count).split(separator: "\n", omittingEmptySubsequences: false)
            let name = parts.first.map(String.init) ?? ""
            if parts.count > 1, let url = URL(string: String(parts[1])), let place = NavigationGuard.place(url) { leavingTo = "\(url.scheme ?? ""):\(place)" }
            showSigning(in: window, text: name.isEmpty ? "Opening…" : "Opening \(name)…", blocking: true)
            return
        }
        if AVCaptureDevice.authorizationStatus(for: .video) == .notDetermined {
            AVCaptureDevice.requestAccess(for: .video) { _ in DispatchQueue.main.async { self.cameraCheck() } }
        } else {
            cameraCheck()
        }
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
    var onLeave: ((URL?) -> Void)?
    // ponytail: offline sticks until the app restarts; retry the hosted launcher on foreground if that bites.
    var offline = false
    var launcherQuery: String?
    static let launcher = URL(string: "https://openhut.dev/phone/")!

    static func hosted(_ url: URL?) -> URL? {
        guard let url, url.scheme == "capacitor", url.host == "localhost", url.path.isEmpty || url.path == "/" else { return nil }
        var hosted = URLComponents(url: launcher, resolvingAgainstBaseURL: false)
        hosted?.query = url.query
        return hosted?.url
    }

    func bundled() -> URL? {
        var page = URLComponents(string: "capacitor://localhost/")
        page?.query = launcherQuery
        return page?.url
    }

    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        if navigationAction.targetFrame?.isMainFrame == true, !offline, let hosted = NavigationGuard.hosted(navigationAction.request.url) {
            launcherQuery = navigationAction.request.url?.query
            decisionHandler(.cancel)
            webView.load(URLRequest(url: hosted))
            return
        }
        let page = { (url: URL?) in url?.absoluteString.components(separatedBy: "#").first }
        let leaving = navigationAction.targetFrame?.isMainFrame == true && webView.url != nil && navigationAction.request.url?.scheme != "about" && page(navigationAction.request.url) != page(webView.url)
        let decide: (WKNavigationActionPolicy) -> Void = { [weak self] policy in
            if policy == .allow && leaving { self?.onLeave?(navigationAction.request.url) }
            decisionHandler(policy)
        }
        if inner?.webView?(webView, decidePolicyFor: navigationAction, decisionHandler: decide) == nil { decide(.allow) }
    }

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
        if navigationResponse.isForMainFrame, let response = navigationResponse.response as? HTTPURLResponse, let url = response.url, response.statusCode >= 500 || (response.statusCode >= 400 && url.host == NavigationGuard.launcher.host), url.scheme != "capacitor", let host = NavigationGuard.place(url) {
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

final class TapWatcher: UIGestureRecognizer, UIGestureRecognizerDelegate {
    var onTap: ((UITouch, Bool) -> Void)?
    var covered: (() -> Bool)?
    private var start: (point: CGPoint, at: Date, covered: Bool)?

    init() {
        super.init(target: nil, action: nil)
        cancelsTouchesInView = false
        delaysTouchesBegan = false
        delaysTouchesEnded = false
        delegate = self
    }

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
        guard start == nil, touches.count == 1, let touch = touches.first else { return }
        start = (touch.location(in: nil), Date(), covered?() ?? false)
    }

    override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent) {
        guard let start, let touch = touches.first else { return }
        let now = touch.location(in: nil)
        if hypot(now.x - start.point.x, now.y - start.point.y) > 10 { self.start = nil }
    }

    override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) {
        if let start, let touch = touches.first, Date().timeIntervalSince(start.at) <= 0.5 { onTap?(touch, start.covered) }
        state = .failed
    }

    override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) {
        state = .failed
    }

    override func reset() {
        start = nil
    }

    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool {
        true
    }
}
