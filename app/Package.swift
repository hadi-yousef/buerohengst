// swift-tools-version:5.10
import PackageDescription

let package = Package(
    name: "Engine",
    platforms: [.macOS(.v14)],
    targets: [.executableTarget(name: "Engine", path: "Sources/Engine")]
)
