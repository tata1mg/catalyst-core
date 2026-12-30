import AppKit
import AVFoundation
import CatalystCoreLogic
import UniformTypeIdentifiers

/// useCamera on a Mac, which has no camera app to hand over to: a sheet with the picture, a button to take it and,
/// with more than one camera, a choice. The camera runs only while the sheet is open.
@MainActor
final class MacCamera: NSViewController {
    enum Outcome {
        case photo(Data)
        case cancelled
        case failed(String)
    }

    /// Whether there is a camera, and macOS's question to the person. Tests replace both.
    @MainActor
    struct Access {
        var isAttached: @MainActor () -> Bool = { !MacCamera.cameras.isEmpty }
        var ask: (@escaping @Sendable (Bool) -> Void) -> Void = { AVCaptureDevice.requestAccess(for: .video, completionHandler: $0) }
    }

    static var cameras: [AVCaptureDevice] {
        AVCaptureDevice.DiscoverySession(
            deviceTypes: [.builtInWideAngleCamera, .external],
            mediaType: .video,
            position: .unspecified
        ).devices
    }

    private let quality: CGFloat
    private var completion: ((Outcome) -> Void)?
    private let cameras: [AVCaptureDevice]
    private let session = AVCaptureSession()
    private let output = AVCapturePhotoOutput()
    /// Starting and stopping a session blocks.
    private let queue = DispatchQueue(label: "catalyst.camera")
    private lazy var takeButton = NSButton(title: "Take Photo", target: self, action: #selector(take))

    /// `options` is what the page sent: JSON with `quality` high, medium or low, or that word alone.
    init(options: String?, cameras: [AVCaptureDevice], completion: @escaping (Outcome) -> Void) {
        self.cameras = cameras
        self.completion = completion
        let values = options?.data(using: .utf8).flatMap { try? JSONSerialization.jsonObject(with: $0) } as? [String: Any]
        switch (values?["quality"] as? String ?? options)?.lowercased() {
        case "high": quality = CatalystConstants.ImageProcessing.Quality.high
        case "low": quality = CatalystConstants.ImageProcessing.Quality.low
        default: quality = CatalystConstants.ImageProcessing.defaultQuality
        }
        super.init(nibName: nil, bundle: nil)
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { fatalError("init(coder:) is not used") }

    override func loadView() {
        let preview = NSView()
        let layer = AVCaptureVideoPreviewLayer(session: session)
        layer.videoGravity = .resizeAspect
        layer.backgroundColor = .black
        preview.layer = layer
        preview.wantsLayer = true
        preview.setAccessibilityLabel("Camera")

        let picker = NSPopUpButton()
        cameras.forEach { picker.addItem(withTitle: $0.localizedName) }
        picker.target = self
        picker.action = #selector(choose)
        picker.isHidden = cameras.count < 2
        let cancel = NSButton(title: "Cancel", target: self, action: #selector(cancelOperation))
        cancel.keyEquivalent = "\u{1b}"
        takeButton.keyEquivalent = "\r"
        takeButton.isEnabled = false

        let buttons = NSStackView(views: [picker, NSView(), cancel, takeButton])
        let stack = NSStackView(views: [preview, buttons])
        stack.orientation = .vertical
        stack.spacing = 16
        stack.translatesAutoresizingMaskIntoConstraints = false
        view = NSView()
        view.addSubview(stack)
        NSLayoutConstraint.activate([
            preview.widthAnchor.constraint(equalToConstant: 640),
            preview.heightAnchor.constraint(equalToConstant: 360),
            buttons.widthAnchor.constraint(equalTo: preview.widthAnchor),
            stack.topAnchor.constraint(equalTo: view.topAnchor, constant: 20),
            stack.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 20),
            view.trailingAnchor.constraint(equalTo: stack.trailingAnchor, constant: 20),
            view.bottomAnchor.constraint(equalTo: stack.bottomAnchor, constant: 20),
        ])
    }

    override func viewDidAppear() {
        super.viewDidAppear()
        if session.canAddOutput(output) { session.addOutput(output) }
        if let first = cameras.first { use(first) }
    }

    override func viewDidDisappear() {
        super.viewDidDisappear()
        // Closed another way than with a button, such as with its window.
        finish(.cancelled)
    }

    @objc private func choose(_ sender: NSPopUpButton) { use(cameras[sender.indexOfSelectedItem]) }

    private func use(_ camera: AVCaptureDevice) {
        session.beginConfiguration()
        session.sessionPreset = .photo
        session.inputs.forEach(session.removeInput)
        do {
            let input = try AVCaptureDeviceInput(device: camera)
            guard session.canAddInput(input) else { throw CocoaError(.featureUnsupported) }
            session.addInput(input)
        } catch {
            session.commitConfiguration()
            return finish(.failed("The camera is not available: \(error.localizedDescription)"))
        }
        session.commitConfiguration()
        queue.async { [weak self, session] in
            session.startRunning()
            DispatchQueue.main.async { self?.takeButton.isEnabled = session.isRunning }
        }
    }

    @objc private func take() {
        takeButton.isEnabled = false
        output.capturePhoto(with: AVCapturePhotoSettings(), delegate: self)
    }

    override func cancelOperation(_ sender: Any?) { finish(.cancelled) }

    /// Closes the sheet without an answer: the page that asked is gone.
    func close() {
        completion = { _ in }
        finish(.cancelled)
    }

    private func finish(_ outcome: Outcome) {
        guard let completion else { return }
        self.completion = nil
        queue.async { [session] in session.stopRunning() }
        if presentingViewController != nil { dismiss(nil) }
        completion(outcome)
    }

    /// The picture as a JPEG in the quality the page asked for, with its orientation.
    nonisolated static func jpeg(_ data: Data, quality: CGFloat) -> Data? {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { return nil }
        let result = NSMutableData()
        guard let target = CGImageDestinationCreateWithData(result, UTType.jpeg.identifier as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImageFromSource(target, source, 0, [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
        return CGImageDestinationFinalize(target) ? result as Data : nil
    }
}

extension MacCamera: AVCapturePhotoCaptureDelegate {
    nonisolated func photoOutput(_ output: AVCapturePhotoOutput, didFinishProcessingPhoto photo: AVCapturePhoto, error: Error?) {
        let data = error == nil ? photo.fileDataRepresentation() : nil
        DispatchQueue.main.async {
            if let picture = data.flatMap({ Self.jpeg($0, quality: self.quality) }) {
                self.finish(.photo(picture))
            } else {
                self.finish(.failed("The camera did not take a photo: \(error?.localizedDescription ?? "no picture")"))
            }
        }
    }
}
