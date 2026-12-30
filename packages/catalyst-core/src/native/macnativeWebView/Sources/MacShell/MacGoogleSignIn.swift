import AuthenticationServices
import CatalystCoreLogic

/// useGoogleSignIn on a Mac: Google's page in the system's sign-in window, which has the person's browser session.
@MainActor
final class MacGoogleSignIn: NSObject {
    private weak var window: NSWindow?
    private var session: ASWebAuthenticationSession?

    func start(_ params: Any?, in window: NSWindow?, completion: @escaping (Result<[String: Any], GoogleOAuth.Failure>) -> Void) {
        let options = GoogleSignInOptions.from(params: params)
        let serverClientId = (options.clientId ?? ConfigConstants.GoogleSignIn.clientId).trimmingCharacters(in: .whitespaces)
        let clientId = ConfigConstants.GoogleSignIn.iosClientId.trimmingCharacters(in: .whitespaces)
        func refuse(_ message: String) { completion(.failure(.refused(message))) }
        guard ConfigConstants.GoogleSignIn.enabled else { return refuse("Google Sign-In is disabled in config") }
        guard !serverClientId.isEmpty else { return refuse("clientId is required for Google Sign-In") }
        // Google returns to an app only through the scheme of an iOS client. A web client has none.
        guard !clientId.isEmpty else { return refuse("googleSignIn.iosClientId is required for Google Sign-In in the Mac app") }
        guard session == nil else { return refuse("A Google Sign-In request is already in progress") }

        let flow = GoogleOAuth(clientId: clientId, serverClientId: serverClientId)
        guard let url = flow.authorizationURL(scopes: options.additionalScopes ?? [], hint: options.hint, nonce: options.nonce) else {
            return refuse("Google Sign-In could not start")
        }
        self.window = window
        let finish: (Result<[String: Any], GoogleOAuth.Failure>) -> Void = { [weak self] result in
            // The page may have left while Google was answering; the next one must not get the token.
            guard let self, session != nil else { return }
            session = nil
            completion(result)
        }
        let session = ASWebAuthenticationSession(url: url, callbackURLScheme: flow.callbackScheme) { callback, error in
            Task { @MainActor [weak self] in
                // Cancelled by the app: the page that asked is gone.
                guard self?.session != nil else { return }
                do {
                    guard let callback else { throw error ?? GoogleOAuth.Failure.cancelled }
                    let (data, _) = try await URLSession.shared.data(for: flow.tokenRequest(code: flow.code(from: callback)))
                    finish(.success(try GoogleOAuth.result(from: data, nonce: options.nonce)))
                } catch let failure as GoogleOAuth.Failure {
                    finish(.failure(failure))
                } catch ASWebAuthenticationSessionError.canceledLogin {
                    finish(.failure(.cancelled))
                } catch {
                    finish(.failure(.refused(error.localizedDescription)))
                }
            }
        }
        session.presentationContextProvider = self
        self.session = session
        if !session.start() { finish(.failure(.refused("Google Sign-In could not open its window"))) }
    }

    /// Closes the window without an answer.
    func cancel() {
        let running = session
        session = nil
        running?.cancel()
    }
}

extension MacGoogleSignIn: ASWebAuthenticationPresentationContextProviding {
    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        window ?? ASPresentationAnchor()
    }
}
