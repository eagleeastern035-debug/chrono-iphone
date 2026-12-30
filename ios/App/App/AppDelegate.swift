import UIKit
import Capacitor
import UserNotifications
import UniformTypeIdentifiers
import WebKit

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate, UNUserNotificationCenterDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        UNUserNotificationCenter.current().delegate = self
        requestNotificationAuthorization()
        return true
    }

    private func requestNotificationAuthorization() {
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) { _, _ in }
    }

    private func topViewController() -> UIViewController? {
        let scene = UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .first { $0.activationState == .foregroundActive }
            ?? UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
        return scene?.windows.first(where: { $0.isKeyWindow })?.rootViewController
    }

    private func bridgedWebView() -> WKWebView? {
        func walk(_ vc: UIViewController?) -> WKWebView? {
            guard let vc = vc else { return nil }
            if let cap = vc as? CAPBridgeViewController { return cap.bridgedWebView }
            if let nav = vc as? UINavigationController, let found = walk(nav.topViewController) { return found }
            if let tab = vc as? UITabBarController, let found = walk(tab.selectedViewController) { return found }
            for child in vc.children {
                if let found = walk(child) { return found }
            }
            return walk(vc.presentedViewController)
        }
        return walk(topViewController())
    }

    // MARK: - UNUserNotificationCenterDelegate

    func userNotificationCenter(_ center: UNUserNotificationCenter,
                                willPresent notification: UNNotification,
                                withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        // App 前台时由页面内提醒浮层负责显示，避免重复弹两条；后台/锁屏交给系统横幅与铃声
        if UIApplication.shared.applicationState == .active {
            completionHandler([])
        } else {
            completionHandler([.banner, .sound, .badge])
        }
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter,
                                didReceive response: UNNotificationResponse,
                                withCompletionHandler completionHandler: @escaping () -> Void) {
        let info = response.notification.request.content.userInfo
        let id = info["chronoId"] as? String ?? ""
        let title = info["chronoTitle"] as? String ?? "定时提醒"
        let body = info["chronoBody"] as? String ?? ""
        let payload: [Any] = [id, title, body]
        let jsonData = (try? JSONSerialization.data(withJSONObject: payload, options: [])) ?? Data("[\"\",\"定时提醒\",\"\"]".utf8)
        let json = String(data: jsonData, encoding: .utf8) ?? "[]"
        let script = "window.chronoMobileOnNotification && window.chronoMobileOnNotification.apply(null, \(json));"
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { [weak self] in
            self?.bridgedWebView()?.evaluateJavaScript(script, completionHandler: nil)
        }
        completionHandler()
    }

    func application(_ application: UIApplication,
                     configurationForConnecting connectingSceneSession: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: "Default Configuration", sessionRole: connectingSceneSession.role)
        config.delegateClass = SceneDelegate.self
        return config
    }
}

// MARK: - 原生桥接插件：系统本地通知 + JSON 备份文件读写

@objc(ChronoBridgePlugin)
class ChronoBridgePlugin: CAPPlugin, CAPBridgedPlugin, UNUserNotificationCenterDelegate, UIDocumentPickerDelegate {

    let identifier = "ChronoBridgePlugin"
    let jsName = "ChronoBridge"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "requestPermissions", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setBadge", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "notify", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "scheduleReminders", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "exportBackup", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "importBackup", returnType: CAPPluginReturnPromise)
    ]

    private var pendingImportCall: CAPPluginCall?

    @objc func requestPermissions(_ call: CAPPluginCall) {
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) { granted, _ in
            call.resolve(["granted": granted])
        }
    }

    @objc func setBadge(_ call: CAPPluginCall) {
        let count = call.getInt("count") ?? 0
        DispatchQueue.main.async {
            UIApplication.shared.applicationIconBadgeNumber = count
        }
        call.resolve()
    }

    // 立即发送一条系统通知（测试提醒 / 到点即时提醒）
    @objc func notify(_ call: CAPPluginCall) {
        let title = call.getString("title") ?? "时序 · 定时提醒"
        let body = call.getString("body") ?? ""
        let urgent = call.getBool("urgent") ?? false
        let content = makeContent(title: title, body: body, sound: true, id: "", urgent: urgent)
        let request = UNNotificationRequest(identifier: "chrono-now-\(UUID().uuidString)", content: content, trigger: nil)
        UNUserNotificationCenter.current().add(request) { error in
            if let error = error { call.reject(error.localizedDescription) }
            else { call.resolve() }
        }
    }

    // 由 JS 展开未来 60 天的触发点，交给 iOS 系统调度，App 后台或退出也能准时响铃
    @objc func scheduleReminders(_ call: CAPPluginCall) {
        guard let items = call.options["items"] as? [[String: Any]] else {
            call.resolve(["scheduled": 0])
            return
        }
        let center = UNUserNotificationCenter.current()
        center.getPendingNotificationRequests { pending in
            let oldIDs = pending.map { $0.identifier }.filter { $0.hasPrefix("chrono-") }
            if !oldIDs.isEmpty {
                center.removePendingNotificationRequests(withIdentifiers: oldIDs)
            }
            let limit = min(items.count, 60)
            for i in 0..<limit {
                let item = items[i]
                let id = String(item["id"] as? String ?? "rem")
                let title = String(item["title"] as? String ?? "定时提醒")
                let body = String(item["body"] as? String ?? "")
                let sound = item["sound"] as? Bool ?? true
                let urgent = item["urgent"] as? Bool ?? false
                let ts = (item["timestamp"] as? NSNumber)?.doubleValue ?? 0
                let seconds = ts / 1000.0 - Date().timeIntervalSince1970
                if seconds <= 1 || seconds > 60 * 86400 { continue }
                let content = self.makeContent(title: title, body: body, sound: sound, id: id, urgent: urgent)
                let trigger = UNTimeIntervalNotificationTrigger(timeInterval: seconds, repeats: false)
                let request = UNNotificationRequest(identifier: "chrono-\(id)-\(Int(ts))", content: content, trigger: trigger)
                center.add(request, withCompletionHandler: nil)
            }
            call.resolve(["scheduled": limit])
        }
    }

    private func makeContent(title: String, body: String, sound: Bool, id: String, urgent: Bool) -> UNMutableNotificationContent {
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        content.sound = sound ? UNNotificationSound.default : nil
        content.badge = NSNumber(value: 1)
        content.userInfo = [
            "chronoId": id,
            "chronoTitle": title,
            "chronoBody": body,
            "chronoUrgent": urgent
        ]
        return content
    }

    // 导出 JSON 备份：写入文档目录并调起系统分享（可存到「文件」）
    @objc func exportBackup(_ call: CAPPluginCall) {
        guard let json = call.getString("json"), !json.isEmpty else {
            call.reject("备份内容为空")
            return
        }
        let name = call.getString("filename") ?? "时序备份.json"
        let dir = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first!
        let url = dir.appendingPathComponent(name)
        do {
            try json.write(to: url, atomically: true, encoding: .utf8)
            DispatchQueue.main.async {
                guard let vc = self.presentingViewController() else { call.reject("无法打开分享面板"); return }
                let share = UIActivityViewController(activityItems: [url], applicationActivities: nil)
                share.popoverPresentationController?.sourceView = vc.view
                share.completionWithItemsHandler = { _, _, _, _ in call.resolve(["path": url.path]) }
                vc.present(share, animated: true, completion: nil)
            }
        } catch {
            call.reject(error.localizedDescription)
        }
    }

    // 从系统「文件」选择 JSON 备份恢复
    @objc func importBackup(_ call: CAPPluginCall) {
        pendingImportCall = call
        DispatchQueue.main.async {
            guard let vc = self.presentingViewController() else { call.reject("无法打开文件选择器"); return }
            // UTType.json 需要 iOS 16+，工程部署目标为 iOS 15，改用 iOS 14+ 的扩展名构造
            let jsonTypes = [UTType(filenameExtension: "json")].compactMap { $0 }
            let picker = UIDocumentPickerViewController(forOpeningContentTypes: jsonTypes, asCopy: true)
            picker.delegate = self
            picker.allowsMultipleSelection = false
            picker.popoverPresentationController?.sourceView = vc.view
            vc.present(picker, animated: true, completion: nil)
        }
    }

    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        guard let call = pendingImportCall else { return }
        pendingImportCall = nil
        guard let url = urls.first else { call.reject("未选择文件"); return }
        do {
            let text = try String(contentsOf: url, encoding: .utf8)
            call.resolve(["json": text])
        } catch {
            call.reject(error.localizedDescription)
        }
    }

    func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        pendingImportCall?.reject("已取消")
        pendingImportCall = nil
    }

    private func presentingViewController() -> UIViewController? {
        let scene = UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .first { $0.activationState == .foregroundActive }
            ?? UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
        var vc = scene?.windows.first(where: { $0.isKeyWindow })?.rootViewController
        while let presented = vc?.presentedViewController { vc = presented }
        return vc
    }
}
