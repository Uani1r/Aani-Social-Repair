// swift-tools-version:5.9
import PackageDescription

// اختبارات منطق جلسة iOS الفعلي (NativeAuthSession.swift) مع Keychain وهمية
// تحاكي أخطاء Security Framework. المصدر نفسه هو داخل تطبيق Xcode.
let package = Package(
    name: "AaniNativeAuth",
    platforms: [.macOS(.v12), .iOS(.v15)],
    products: [
        .library(name: "AaniNativeAuth", targets: ["AaniNativeAuth"]),
    ],
    targets: [
        .target(
            name: "AaniNativeAuth",
            path: "App/App",
            exclude: [
                "AaniBridgeViewController.swift",
                "AppDelegate.swift",
                "CallAudioPlugin.swift",
                "NativeCallManager.swift",
                "NativeCallPlugin.swift",
                "NativeSupabase.swift",
                "SceneDelegate.swift",
                "App.entitlements",
                "App.Release.entitlements",
                "Info.plist",
                "Assets.xcassets",
                "Base.lproj",
            ],
            sources: ["NativeAuthSession.swift"]
        ),
        .testTarget(
            name: "AaniNativeAuthTests",
            dependencies: ["AaniNativeAuth"],
            path: "AppAuthTests"
        ),
    ]
)
