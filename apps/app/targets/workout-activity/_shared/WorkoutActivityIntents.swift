import AppIntents
import Foundation
// `internal` as Expo's generated provider imports it: two access levels for one module do not compile.
#if canImport(LyftrWorkoutActivity)
internal import LyftrWorkoutActivity
#endif

// The buttons of the Live Activity. This file is in `_shared`, so it is compiled twice: into the
// extension, which only needs the types to draw a button, and into the app, where the system runs
// perform() (a LiveActivityIntent always runs in the app's process). Only the app has the module
// that does the work, hence canImport.
//
// The titles are never shown: the intents are not offered in Shortcuts or Siri.
@available(iOS 17.0, *)
enum WorkoutActivityPress {
  static func send(_ kind: String, sessionId: String, renderSeq: Int) async {
    #if canImport(LyftrWorkoutActivity)
    await WorkoutActivityRemote.press(kind: kind, sessionId: sessionId, renderSeq: renderSeq)
    #else
    if !Bundle.main.bundlePath.hasSuffix(".appex") {
      NSLog("LyftrWorkoutActivity: the app was built without the module; the press %@ was dropped", kind)
    }
    #endif
  }
}

@available(iOS 17.0, *)
struct WorkoutSetDoneIntent: LiveActivityIntent {
  static let title: LocalizedStringResource = "Set done"
  static let isDiscoverable = false
  static let authenticationPolicy: IntentAuthenticationPolicy = .alwaysAllowed

  @Parameter(title: "Workout") var sessionId: String
  @Parameter(title: "Drawn") var renderSeq: Int

  init() {}
  init(sessionId: String, renderSeq: Int) {
    self.sessionId = sessionId
    self.renderSeq = renderSeq
  }

  func perform() async throws -> some IntentResult {
    await WorkoutActivityPress.send("set_done", sessionId: sessionId, renderSeq: renderSeq)
    return .result()
  }
}

@available(iOS 17.0, *)
struct WorkoutAddRestIntent: LiveActivityIntent {
  static let title: LocalizedStringResource = "More rest"
  static let isDiscoverable = false
  static let authenticationPolicy: IntentAuthenticationPolicy = .alwaysAllowed

  @Parameter(title: "Workout") var sessionId: String
  @Parameter(title: "Drawn") var renderSeq: Int

  init() {}
  init(sessionId: String, renderSeq: Int) {
    self.sessionId = sessionId
    self.renderSeq = renderSeq
  }

  func perform() async throws -> some IntentResult {
    await WorkoutActivityPress.send("rest_add", sessionId: sessionId, renderSeq: renderSeq)
    return .result()
  }
}

@available(iOS 17.0, *)
struct WorkoutSkipRestIntent: LiveActivityIntent {
  static let title: LocalizedStringResource = "Skip rest"
  static let isDiscoverable = false
  static let authenticationPolicy: IntentAuthenticationPolicy = .alwaysAllowed

  @Parameter(title: "Workout") var sessionId: String
  @Parameter(title: "Drawn") var renderSeq: Int

  init() {}
  init(sessionId: String, renderSeq: Int) {
    self.sessionId = sessionId
    self.renderSeq = renderSeq
  }

  func perform() async throws -> some IntentResult {
    await WorkoutActivityPress.send("rest_skip", sessionId: sessionId, renderSeq: renderSeq)
    return .result()
  }
}

@available(iOS 17.0, *)
struct WorkoutUndoIntent: LiveActivityIntent {
  static let title: LocalizedStringResource = "Undo"
  static let isDiscoverable = false
  static let authenticationPolicy: IntentAuthenticationPolicy = .alwaysAllowed

  @Parameter(title: "Workout") var sessionId: String
  @Parameter(title: "Drawn") var renderSeq: Int

  init() {}
  init(sessionId: String, renderSeq: Int) {
    self.sessionId = sessionId
    self.renderSeq = renderSeq
  }

  func perform() async throws -> some IntentResult {
    await WorkoutActivityPress.send("undo", sessionId: sessionId, renderSeq: renderSeq)
    return .result()
  }
}
