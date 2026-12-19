import AppKit
import Security
import WebKit

let kopfHoehe: CGFloat = 46
let fensterGrund = NSColor(name: nil) { a in
    a.bestMatch(from: [.darkAqua, .aqua]) == .darkAqua ? NSColor(red: 22 / 255, green: 22 / 255, blue: 24 / 255, alpha: 1) : NSColor(red: 236 / 255, green: 236 / 255, blue: 238 / 255, alpha: 1)
}

struct Vorschau {
    let bereich: String, ziel: String
    var erscheinung: String? = nil, warte: Double = 3, tab: String? = nil
    static func lesen() -> Vorschau? {
        let a = CommandLine.arguments
        guard let i = a.firstIndex(of: "--vorschau"), i + 2 < a.count else { return nil }
        var v = Vorschau(bereich: a[i + 1], ziel: a[i + 2])
        if let j = a.firstIndex(of: "--erscheinung"), j + 1 < a.count { v.erscheinung = a[j + 1] }
        if let j = a.firstIndex(of: "--warte"), j + 1 < a.count, let w = Double(a[j + 1]) { v.warte = w }
        if let j = a.firstIndex(of: "--tab"), j + 1 < a.count { v.tab = a[j + 1] }
        return v
    }
}

final class VorschauFenster: NSWindow { override func constrainFrameRect(_ r: NSRect, to s: NSScreen?) -> NSRect { r } }

final class EngineWebView: WKWebView {
    override func mouseDown(with event: NSEvent) {
        let p = convert(event.locationInWindow, from: nil), y = isFlipped ? p.y : bounds.height - p.y
        if y < kopfHoehe {
            evaluateJavaScript("window.engineZiehen ? window.engineZiehen(\(p.x), \(y)) : false") { [weak self] r, _ in
                guard (r as? Bool) == true, let f = self?.window else { return }
                if event.clickCount == 2 { f.zoom(nil) } else { f.performDrag(with: event) }
            }
        }
        super.mouseDown(with: event)
    }
}

@MainActor
final class Hülle: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    let ordner: URL
    let vorschau = Vorschau.lesen()
    var fenster: NSWindow!
    var web: EngineWebView!
    var server: Process?
    var port = 3100
    var bereiche: [(name: String, taste: Int)] = []
    var name = "Engine"
    let eingebaut: Bool
    let fensterSchluessel: String = {
        var b = [UInt8](repeating: 0, count: 32)
        guard SecRandomCopyBytes(kSecRandomDefault, b.count, &b) == errSecSuccess else { return "" }
        return b.map { String(format: "%02x", $0) }.joined()
    }()
    var selbstGestartet = false

    override init() {
        let drin = Bundle.main.resourceURL?.appendingPathComponent("engine")
        eingebaut = drin.map { FileManager.default.fileExists(atPath: $0.appendingPathComponent("server.mjs").path) } ?? false
        let plist = Bundle.main.object(forInfoDictionaryKey: "EngineOrdner") as? String
        ordner = eingebaut ? drin! : URL(fileURLWithPath: plist ?? ProcessInfo.processInfo.environment["ENGINE_ORDNER"] ?? FileManager.default.currentDirectoryPath + "/..")
        super.init()
        if let d = try? Data(contentsOf: ordner.appendingPathComponent("engine.json")), let j = try? JSONSerialization.jsonObject(with: d) as? [String: Any] {
            if let p = j["port"] as? Int { port = p }
            if let n = j["name"] as? String { name = n }
            bereiche = (j["bereiche"] as? [[String: Any]] ?? []).enumerated().compactMap { i, b in (b["name"] as? String).map { ($0, b["taste"] as? Int ?? i + 1) } }
        }
        if let p = ProcessInfo.processInfo.environment["ENGINE_PORT"].flatMap(Int.init) { port = p }
    }

    func applicationDidFinishLaunching(_ n: Notification) {
        menueBauen()
        let still = vorschau != nil
        let w: NSWindow = still
            ? VorschauFenster(contentRect: NSRect(x: 40, y: 40, width: 1600, height: 1000), styleMask: [.borderless], backing: .buffered, defer: false)
            : NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1440, height: 900), styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView], backing: .buffered, defer: false)
        w.titlebarAppearsTransparent = true; w.titleVisibility = .hidden; w.backgroundColor = fensterGrund; w.isReleasedWhenClosed = false
        w.title = name
        if let e = vorschau?.erscheinung { w.appearance = NSAppearance(named: e == "hell" ? .aqua : .darkAqua) }
        let k = WKWebViewConfiguration()
        k.userContentController.add(self, name: "engine")
        web = EngineWebView(frame: NSRect(origin: .zero, size: w.contentLayoutRect.size), configuration: k)
        web.navigationDelegate = self; web.uiDelegate = self; web.autoresizingMask = [.width, .height]; web.setValue(false, forKey: "drawsBackground")
        w.contentView = web
        fenster = w
        if still { w.alphaValue = 0; w.ignoresMouseEvents = true; w.hasShadow = false; w.orderBack(nil) } else { if !w.setFrameUsingName("EngineFenster") { w.center() }; w.setFrameAutosaveName("EngineFenster"); w.makeKeyAndOrderFront(nil); NSApp.activate(ignoringOtherApps: true) }
        ampel()
        for n in [NSWindow.didResizeNotification, NSWindow.didBecomeKeyNotification, NSWindow.didExitFullScreenNotification] {
            NotificationCenter.default.addObserver(forName: n, object: w, queue: .main) { [weak self] _ in MainActor.assumeIsolated { self?.ampel() } }
        }
        Task { @MainActor in
            await serverStarten()
            if selbstGestartet, !fensterSchluessel.isEmpty {
                let quelle = "if (window.top === window && self.origin === 'http://localhost:\(port)' && location.pathname.indexOf('/app/') === 0) window.__engineFenster = '\(fensterSchluessel)';"
                web.configuration.userContentController.addUserScript(WKUserScript(source: quelle, injectionTime: .atDocumentStart, forMainFrameOnly: true))
            }
            var u = URLComponents(string: "http://localhost:\(port)/app/")!
            if let b = vorschau?.bereich { u.queryItems = [URLQueryItem(name: "bereich", value: b)] + (vorschau?.tab.map { [URLQueryItem(name: "tab", value: $0)] } ?? []) }
            web.load(URLRequest(url: u.url!))
            if let v = vorschau { await bild(v) }
        }
    }
    func applicationShouldTerminateAfterLastWindowClosed(_ s: NSApplication) -> Bool { true }
    func applicationWillTerminate(_ n: Notification) { server?.terminate() }

    func ampel() {
        guard let w = fenster, let zu = w.standardWindowButton(.closeButton), let leiste = zu.superview?.superview else { return }
        var f = leiste.frame; f.size.height = kopfHoehe; f.origin.y = (leiste.superview?.bounds.height ?? w.frame.height) - kopfHoehe; leiste.frame = f
        if let a = zu.superview { var r = a.frame; r.size.height = kopfHoehe; r.origin.y = 0; a.frame = r }
        for art in [NSWindow.ButtonType.closeButton, .miniaturizeButton, .zoomButton] {
            guard let k = w.standardWindowButton(art), let o = k.superview else { continue }
            k.setFrameOrigin(NSPoint(x: k.frame.origin.x, y: ((o.bounds.height - k.frame.height) / 2).rounded()))
        }
    }

    func laeuft() async -> Bool {
        guard let u = URL(string: "http://localhost:\(port)/api/engine") else { return false }
        var r = URLRequest(url: u); r.timeoutInterval = 1
        return ((try? await URLSession.shared.data(for: r))?.1 as? HTTPURLResponse)?.statusCode == 200
    }
    func serverStarten() async {
        if eingebaut, await laeuft(), let frei = freierPort() { port = frei }
        if await laeuft() { return }
        let eigen = Bundle.main.resourceURL?.appendingPathComponent("node/bin/node").path
        let orte = (eingebaut ? [eigen].compactMap { $0 } : []) + ["/opt/homebrew/bin/node", "/usr/local/bin/node", NSHomeDirectory() + "/.local/bin/node"]
        guard let node = orte.first(where: { FileManager.default.isExecutableFile(atPath: $0) }) else { return }
        let p = Process(); p.executableURL = URL(fileURLWithPath: node); p.arguments = ["server.mjs"]; p.currentDirectoryURL = ordner
        var env = ProcessInfo.processInfo.environment; env["PORT"] = String(port)
        env["ENGINE_ELTERN"] = String(ProcessInfo.processInfo.processIdentifier)
        env["PATH"] = "/opt/homebrew/bin:/usr/local/bin:" + NSHomeDirectory() + "/.local/bin:" + (env["PATH"] ?? "/usr/bin:/bin")
        let pfad = { (s: String) in URL(fileURLWithPath: s).standardizedFileURL.path }
        if eingebaut, let fremd = env["ENGINE_HEIMAT_DATEN"], let d = env["ENGINE_DATEN"], pfad(fremd) == pfad(d) { env.removeValue(forKey: "ENGINE_DATEN") }
        if eingebaut, env["ENGINE_DATEN"] == nil {
            let d = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent(name)
            try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true); env["ENGINE_DATEN"] = d.path
        }
        if eingebaut { env.removeValue(forKey: "ENGINE_SCHLUESSEL_ORDNER"); env.removeValue(forKey: "NODE_OPTIONS") }
        let leitung = Pipe()
        if !fensterSchluessel.isEmpty { p.standardInput = leitung; env["ENGINE_FENSTER_LEITUNG"] = "1" }
        p.environment = env
        do {
            try p.run(); server = p
            if !fensterSchluessel.isEmpty {
                try leitung.fileHandleForWriting.write(contentsOf: Data((fensterSchluessel + "\n").utf8))
                try leitung.fileHandleForWriting.close()
                selbstGestartet = true
            }
        } catch { FileHandle.standardError.write(Data("Server oder Fenster-Schlüssel: \(error.localizedDescription)\n".utf8)) }
        for _ in 0..<50 { if await laeuft() { return }; try? await Task.sleep(nanoseconds: 100_000_000) }
    }

    func freierPort() -> Int? {
        let s = socket(AF_INET, SOCK_STREAM, 0); guard s >= 0 else { return nil }; defer { close(s) }
        var a = sockaddr_in(); a.sin_len = UInt8(MemoryLayout<sockaddr_in>.size); a.sin_family = sa_family_t(AF_INET); a.sin_port = 0; a.sin_addr.s_addr = inet_addr("127.0.0.1")
        var l = socklen_t(MemoryLayout<sockaddr_in>.size)
        let ok = withUnsafeMutablePointer(to: &a) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { Darwin.bind(s, $0, l) == 0 && getsockname(s, $0, &l) == 0 } }
        return ok ? Int(UInt16(bigEndian: a.sin_port)) : nil
    }

    func menueBauen() {
        let haupt = NSMenu()
        func menue(_ t: String, _ f: (NSMenu) -> Void) { let i = NSMenuItem(); let m = NSMenu(title: t); f(m); i.submenu = m; haupt.addItem(i) }
        func e(_ m: NSMenu, _ t: String, _ a: Selector?, _ k: String = "", _ mod: NSEvent.ModifierFlags = .command, ziel: AnyObject? = nil) -> NSMenuItem {
            let x = NSMenuItem(title: t, action: a, keyEquivalent: k); x.keyEquivalentModifierMask = mod; x.target = ziel; m.addItem(x); return x
        }
        menue("Engine") { m in _ = e(m, "Ausblenden", #selector(NSApplication.hide(_:)), "h"); _ = e(m, "Beenden", #selector(NSApplication.terminate(_:)), "q") }
        menue("Bearbeiten") { m in
            _ = e(m, "Widerrufen", Selector(("undo:")), "z"); _ = e(m, "Wiederholen", Selector(("redo:")), "z", [.command, .shift])
            _ = e(m, "Ausschneiden", #selector(NSText.cut(_:)), "x"); _ = e(m, "Kopieren", #selector(NSText.copy(_:)), "c"); _ = e(m, "Einsetzen", #selector(NSText.paste(_:)), "v"); _ = e(m, "Alles auswählen", #selector(NSText.selectAll(_:)), "a")
        }
        menue("Bereich") { m in for b in bereiche where (1...9).contains(b.taste) { e(m, b.name, #selector(bereich(_:)), String(b.taste), ziel: self).tag = b.taste } }
        menue("Ansicht") { m in
            _ = e(m, "Neu laden", #selector(neuLaden), "r", ziel: self); _ = e(m, "Im Browser öffnen", #selector(imBrowser), "o", [.command, .shift], ziel: self)
            _ = e(m, "Code für den Browser …", #selector(browserCode), ziel: self)
        }
        NSApp.mainMenu = haupt
    }
    @objc func bereich(_ s: NSMenuItem) { web.evaluateJavaScript("window.engineBereich && window.engineBereich(\(s.tag))", completionHandler: nil) }
    @objc func neuLaden() { web.reload() }
    @objc func imBrowser() { if let u = web.url { NSWorkspace.shared.open(u) } }
    @objc func browserCode() {
        func zeige(_ titel: String, _ text: String) { let a = NSAlert(); a.messageText = titel; a.informativeText = text; a.addButton(withTitle: "OK"); a.runModal() }
        guard selbstGestartet, let u = URL(string: "http://localhost:\(port)/api/app/fenster/code") else {
            zeige("Kein Code", "Diese App hat die Engine nicht selbst gestartet. Der Code steht im Terminal, in dem die Engine läuft."); return
        }
        var r = URLRequest(url: u); r.httpMethod = "POST"; r.timeoutInterval = 5; r.httpBody = Data("{}".utf8)
        r.setValue("application/json", forHTTPHeaderField: "Content-Type"); r.setValue(fensterSchluessel, forHTTPHeaderField: "X-Engine-Fenster")
        Task { @MainActor in
            let d = (try? await URLSession.shared.data(for: r))?.0
            let j = d.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
            if let c = j?["code"] as? String { zeige("Code für den Browser: \(c)", "Im Browser eingeben, sobald er danach fragt. Der Code gilt einmal und 5 Minuten.") }
            else { zeige("Kein Code", (j?["fehler"] as? String) ?? "Die Engine antwortet nicht.") }
        }
    }

    func nachAussen(_ u: URL) {
        guard ["http", "https", "file"].contains(u.scheme?.lowercased() ?? "") else { return }
        NSWorkspace.shared.open(u)
    }

    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void) {
        if let u = a.request.url, u.host != "localhost", u.host != "127.0.0.1", u.scheme?.hasPrefix("http") == true { nachAussen(u); decisionHandler(.cancel); return }
        decisionHandler(.allow)
    }
    func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures f: WKWindowFeatures) -> WKWebView? {
        if let u = a.request.url { nachAussen(u) }
        return nil
    }
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        guard let d = m.body as? [String: Any], herkunftEigen(m.frameInfo) else { return }
        if let s = d["extern"] as? String, let u = URL(string: s) { nachAussen(u); return }
        if let s = d["fenster"] as? String, let b = URL(string: "http://localhost:\(port)/"), let u = URL(string: s, relativeTo: b)?.absoluteURL, u.host == "localhost" || u.host == "127.0.0.1", u.port == port { NSWorkspace.shared.open(u); return }
    }

    func herkunftEigen(_ f: WKFrameInfo) -> Bool {
        let o = f.securityOrigin
        return o.protocol.lowercased() == "http" && (o.host == "localhost" || o.host == "127.0.0.1") && o.port == port
    }

    nonisolated func webView(_ w: WKWebView, runOpenPanelWith p: WKOpenPanelParameters, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping @MainActor @Sendable ([URL]?) -> Void) {
        Task { @MainActor in
            let panel = NSOpenPanel(); panel.allowsMultipleSelection = p.allowsMultipleSelection; panel.canChooseDirectories = false
            completionHandler(panel.runModal() == .OK ? panel.urls : nil)
        }
    }
    nonisolated func webView(_ w: WKWebView, runJavaScriptAlertPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping @MainActor @Sendable () -> Void) {
        Task { @MainActor in
            let a = NSAlert(); a.messageText = m; a.addButton(withTitle: "OK"); a.runModal(); completionHandler()
        }
    }
    nonisolated func webView(_ w: WKWebView, runJavaScriptConfirmPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping @MainActor @Sendable (Bool) -> Void) {
        Task { @MainActor in
            let a = NSAlert(); a.messageText = m; a.addButton(withTitle: "OK"); a.addButton(withTitle: "Abbrechen")
            completionHandler(a.runModal() == .alertFirstButtonReturn)
        }
    }
    nonisolated func webView(_ w: WKWebView, runJavaScriptTextInputPanelWithPrompt p: String, defaultText t: String?, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping @MainActor @Sendable (String?) -> Void) {
        Task { @MainActor in
            let a = NSAlert(); a.messageText = p; a.addButton(withTitle: "OK"); a.addButton(withTitle: "Abbrechen")
            let feld = NSTextField(string: t ?? ""); feld.frame = NSRect(x: 0, y: 0, width: 300, height: 24); a.accessoryView = feld; a.window.initialFirstResponder = feld
            completionHandler(a.runModal() == .alertFirstButtonReturn ? feld.stringValue : nil)
        }
    }

    func bild(_ v: Vorschau) async {
        for _ in 0..<120 { try? await Task.sleep(nanoseconds: 250_000_000); if let r = try? await web.evaluateJavaScript("window.engineBereit === true") as? Bool, r { break } }
        try? await Task.sleep(nanoseconds: UInt64(v.warte * 1_000_000_000))
        let fertig = "document.fonts.status === 'loaded' && [...document.images].filter((i) => { const r = i.getBoundingClientRect(); return r.width > 0 && r.top < 1000 && r.bottom > 0; }).every((i) => i.complete)"
        for _ in 0..<40 { if let r = try? await web.evaluateJavaScript(fertig) as? Bool, r { break }; try? await Task.sleep(nanoseconds: 250_000_000) }
        try? await Task.sleep(nanoseconds: 200_000_000)
        let k = WKSnapshotConfiguration(); k.rect = CGRect(x: 0, y: 0, width: 1600, height: 1000)
        if let b = try? await web.takeSnapshot(configuration: k), let t = b.tiffRepresentation, let rep = NSBitmapImageRep(data: t), let png = rep.representation(using: .png, properties: [:]) {
            try? png.write(to: URL(fileURLWithPath: v.ziel)); FileHandle.standardError.write(Data("geschrieben: \(v.ziel)\n".utf8))
        }
        NSApp.terminate(nil)
    }
}



signal(SIGPIPE, SIG_IGN)
let app = NSApplication.shared
let huelle = MainActor.assumeIsolated { Hülle() }
app.delegate = huelle
app.setActivationPolicy(Vorschau.lesen() != nil ? .accessory : .regular)
app.run()
