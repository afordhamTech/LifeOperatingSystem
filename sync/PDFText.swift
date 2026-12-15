import PDFKit
import Foundation

guard CommandLine.arguments.count == 2,
      let doc = PDFDocument(url: URL(fileURLWithPath: CommandLine.arguments[1])),
      !doc.isLocked, doc.allowsCopying else { exit(1) }
var count = 0
for i in 0..<min(doc.pageCount, 400) {
    let page = doc.page(at: i)?.string?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    guard !page.isEmpty else { continue }
    print("Page \(i + 1)\n" + page)
    count += page.utf8.count
    if count >= 120000 { break }
}
