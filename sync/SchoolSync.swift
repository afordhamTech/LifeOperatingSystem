import Foundation
import Security
import LocalAuthentication
import Darwin

let home = FileManager.default.homeDirectoryForCurrentUser
let app = home.appendingPathComponent("Library/Application Support/Life OS School Sync")
let setup = CommandLine.arguments.dropFirst().first == "setup"
let forget = CommandLine.arguments.dropFirst().first == "disconnect"
let providers = ["Canvas", "Hedy"]

func query(_ provider: String) -> [String: Any] {
    [kSecClass as String: kSecClassGenericPassword,
     kSecAttrAccount as String: "personal",
     kSecAttrService as String: "app.chancetheory.school-sync." + provider]
}

func fail(_ message: String) -> Never {
    FileHandle.standardError.write(Data((message + "\n").utf8))
    exit(1)
}

func save(_ provider: String) {
    var buffer = [CChar](repeating: 0, count: 4096)
    let prompt = provider + " personal API key (hidden, Return to skip or keep current): "
    let count = buffer.count
    guard readpassphrase(prompt, &buffer, count, RPP_REQUIRE_TTY) != nil else {
        fail("Open Connect Life OS Sources in Terminal to set up access.")
    }
    defer { buffer.withUnsafeMutableBytes { _ = memset_s($0.baseAddress!, $0.count, 0, $0.count) } }
    let value = String(cString: buffer).trimmingCharacters(in: .whitespacesAndNewlines)
    if value.isEmpty { return }
    guard value.count > 10, value.utf8.count < count-1, !value.contains(where: \.isWhitespace) else {
        fail("Invalid entry for \(provider). Please run setup again.")
    }
    let identity = query(provider)
    let data = [kSecValueData as String: Data(value.utf8)]
    var status = SecItemUpdate(identity as CFDictionary, data as CFDictionary)
    if status == errSecItemNotFound {
        status = SecItemAdd(identity.merging(data) { _, new in new } as CFDictionary, nil)
    }
    guard status == errSecSuccess else { fail("Could not save \(provider) in this Mac's Keychain.") }
    print("\(provider) saved in Keychain. Connection still needs verification.")
}

func readKey(_ provider: String) -> String? {
    var q = query(provider)
    q[kSecReturnData as String] = true
    let context = LAContext()
    context.interactionNotAllowed = !setup
    q[kSecUseAuthenticationContext as String] = context
    var result: CFTypeRef?
    let status = SecItemCopyMatching(q as CFDictionary, &result)
    if status == errSecItemNotFound { return nil }
    guard status == errSecSuccess, let data = result as? Data else {
        fail("Keychain unavailable. Keeping the previous inbox. Open Connect Life OS Sources while unlocked.")
    }
    return String(data: data, encoding: .utf8)
}

if forget {
    for provider in providers {
        let status = SecItemDelete(query(provider) as CFDictionary)
        if status != errSecSuccess && status != errSecItemNotFound { fail("Keychain could not remove the \(provider) entry.") }
    }
    print("Disconnected both providers. Your saved study files remain on this Mac.")
    exit(0)
}
if setup {
    print("""
    Life OS • Personal course sync
    Use only your own account if your school permits personal API access.
    Mercer Canvas → Account → Settings → Approved Integrations → New Access Token
    Hedy → Settings → Automation & Data → API Access (US region, Pro and Cloud Sync required)
    Leave an entry blank to use saved exports instead. Keep keys out of chat.
    """)
    for p in providers { save(p) }
    print("Checking courses. This can take several minutes.")
}
let lock = open(app.appendingPathComponent("sync.lock").path, O_CREAT | O_RDWR, 0o600)
guard lock >= 0, flock(lock, LOCK_EX | LOCK_NB) == 0 else { fail("Sync already running or unavailable. Try again later.") }
var settings = [String: String]()
for p in providers { settings[p.lowercased()+"Token"] = readKey(p) }
let pipe = Pipe()
let worker = Process()
worker.executableURL = URL(fileURLWithPath: "/usr/local/bin/node")
worker.arguments = [app.appendingPathComponent("collector.cjs").path]
worker.standardInput = pipe
worker.environment = ["PATH":"/usr/local/bin:/usr/bin:/bin","HOME":home.path]
do {
    let payload = try JSONSerialization.data(withJSONObject: settings)
    try worker.run()
    try pipe.fileHandleForWriting.write(contentsOf: payload)
    try pipe.fileHandleForWriting.close()
    worker.waitUntilExit()
    exit(worker.terminationStatus)
} catch { fail("Unable to run the school sync. Check the local installation.") }
