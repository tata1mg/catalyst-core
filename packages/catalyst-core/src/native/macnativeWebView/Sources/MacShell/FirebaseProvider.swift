// Compiled with mac.push "firebase" only: the build adds the package then.
#if canImport(FirebaseMessaging)
import CatalystCoreLogic
import FirebaseCore
import FirebaseMessaging

/// The server talks to Firebase, as for the phones. Info.plist turns off what the SDK would do by itself: replacing
/// the app delegate's methods, and asking Google for a token before the page did.
struct FirebaseProvider: PushProvider {
    let name = "fcm"

    func token(for deviceToken: Data) async throws -> String {
        let messaging = try messaging()
        messaging.setAPNSToken(deviceToken, type: MacConfig.pushEnvironment == "production" ? .prod : .sandbox)
        return try await messaging.token()
    }

    func subscribe(to topic: String) async throws { try await messaging().subscribe(toTopic: topic) }
    func unsubscribe(from topic: String) async throws { try await messaging().unsubscribe(fromTopic: topic) }

    /// configure() stops the app when the file is missing, so that is asked first.
    private func messaging() throws -> Messaging {
        if FirebaseApp.app() == nil {
            guard Bundle.main.path(forResource: "GoogleService-Info", ofType: "plist") != nil else {
                throw PushError("GoogleService-Info.plist is not in the app")
            }
            FirebaseApp.configure()
        }
        return Messaging.messaging()
    }
}
#endif
