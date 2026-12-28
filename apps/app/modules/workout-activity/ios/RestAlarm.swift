import Foundation
import UIKit
import UserNotifications

// The alert at the end of a rest: one local notification, set, moved and removed with the
// snapshot. It is called from the same place that redraws the activity, so it follows a press on
// the card with JavaScript asleep exactly as it follows the app. With the app in front the system
// shows no banner for it (the app sets no presentation), and the app has its own signal there.
//
// It is a vibration, not a sound, unless the person asks for the sound: outside the app iOS lets
// an app vibrate the phone in no other way than through a notification, and a notification
// vibrates as part of playing a sound. So the default plays a sound file that holds silence
// (scripts/make-silent-sound.py). Whether that vibrates a locked iPhone, with the ring switch on
// and off, only a real iPhone can tell.
enum RestAlarm {
  /// In the app's bundle (the podspec's `resources`). If it were missing the system would play
  /// its own sound instead; the simulator job fails when the built app does not hold it.
  static let silentSound = "lyftr-rest-silent.wav"

  private static let center = UNUserNotificationCenter.current()
  private static let line = Line()

  /// Asks for `sync` without waiting for it. A press must answer at once: with the alert set
  /// inside the press, "+15 s" took more than 17 s to show on the card and the next press came
  /// to nothing (simulator run 51681392615). The work is done in the order it was asked for,
  /// and the system is asked to let the process finish it after the press has returned.
  static func follow(_ snapshot: ActivitySnapshot?, record: URL?) async {
    await line.add(snapshot, record: record)
  }

  private actor Line {
    private var last: Task<Void, Never>?

    func add(_ snapshot: ActivitySnapshot?, record: URL?) {
      let before = last
      last = Task {
        await before?.value
        let started = Date()
        let hold = await MainActor.run { UIApplication.shared.beginBackgroundTask(withName: "lyftr.rest-end") }
        await RestAlarm.sync(snapshot, record: record)
        NSLog("LyftrPress alert synced after %d ms", Int(Date().timeIntervalSince(started) * 1000))
        await MainActor.run { UIApplication.shared.endBackgroundTask(hold) }
        // The record once more a moment later, outside the line: the system takes a delivered
        // alert off asynchronously, and the next press must not wait for that.
        Task {
          let later = await MainActor.run { UIApplication.shared.beginBackgroundTask(withName: "lyftr.rest-end-record") }
          try? await Task.sleep(nanoseconds: 400_000_000)
          await RestAlarm.writeRecord(to: record, at: Int64((Date.now.timeIntervalSince1970 * 1000).rounded()))
          await MainActor.run { UIApplication.shared.endBackgroundTask(later) }
        }
      }
    }

    func settled() async { await last?.value }
  }

  /// Everything asked for so far is done.
  static func settled() async { await line.settled() }

  /// Makes the phone hold what the snapshot asks for. Whatever was delivered before is taken
  /// off the screen: a press or the app itself has answered it.
  static func sync(_ snapshot: ActivitySnapshot?, record: URL?) async {
    let now = Int64((Date.now.timeIntervalSince1970 * 1000).rounded())
    center.removeDeliveredNotifications(withIdentifiers: [RestAlarmRule.id])
    if let plan = RestAlarmRule.plan(for: snapshot, nowMs: now) {
      let content = UNMutableNotificationContent()
      content.title = plan.title
      content.sound = plan.sound ? .default : UNNotificationSound(named: UNNotificationSoundName(silentSound))
      // Breaks through a Focus only where the build has the entitlement and the person allows it;
      // without it the system treats this as an ordinary alert.
      content.interruptionLevel = .timeSensitive
      content.threadIdentifier = RestAlarmRule.id
      content.userInfo = ["fires_at": NSNumber(value: plan.firesAt), "session_id": plan.sessionId, "sound": plan.sound ? "default" : silentSound]
      // To the whole second after the end: never before the card says the rest is over.
      let date = Date(timeIntervalSince1970: (Double(plan.firesAt) / 1000).rounded(.up))
      let parts = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute, .second], from: date)
      let trigger = UNCalendarNotificationTrigger(dateMatching: parts, repeats: false)
      // The same name again replaces the one before: this is how "+15 s" moves it.
      try? await center.add(UNNotificationRequest(identifier: RestAlarmRule.id, content: content, trigger: trigger))
    } else {
      center.removePendingNotificationRequests(withIdentifiers: [RestAlarmRule.id])
    }
    await writeRecord(to: record, at: now)
  }

  /// What the system says about alerts from this app: "undetermined" until its question has
  /// been answered, then "granted" or "denied".
  static func permission() async -> String {
    switch await center.notificationSettings().authorizationStatus {
    case .notDetermined: return "undetermined"
    case .denied: return "denied"
    default: return "granted"
    }
  }

  /// The system's question. Only the app's own "Turn on" leads here, never a launch and never a
  /// rest by itself. True when the answer was yes.
  static func ask() async -> Bool {
    (try? await center.requestAuthorization(options: [.alert, .sound])) ?? false
  }


  // What the system holds after the change, read back from it and kept beside the snapshot: the
  // simulator proof reads this file, since nothing outside the app can ask the system.
  static func writeRecord(to url: URL?, at now: Int64) async {
    guard let url else { return }
    let pending = await center.pendingNotificationRequests().filter { $0.identifier == RestAlarmRule.id }
    let delivered = await center.deliveredNotifications().filter { $0.request.identifier == RestAlarmRule.id }
    let status = await center.notificationSettings().authorizationStatus
    let allowed: Bool = status == .authorized || status == .provisional || status == .ephemeral
    let asked: Bool = status != .notDetermined
    var fires: [Int64] = []
    for request in pending {
      fires.append((request.content.userInfo["fires_at"] as? NSNumber)?.int64Value ?? 0)
    }
    var sound: String = ""
    var words: [String] = []
    if let first = pending.first {
      sound = (first.content.userInfo["sound"] as? String) ?? ""
      if !first.content.title.isEmpty { words.append(first.content.title) }
      if !first.content.body.isEmpty { words.append(first.content.body) }
    }
    let record: [String: Any] = [
      "at": now,
      "allowed": allowed,
      "asked": asked,
      "pending": fires,
      "sound": sound,
      "words": words,
      "delivered": delivered.count,
    ]
    if let data = try? JSONSerialization.data(withJSONObject: record, options: [.sortedKeys]) {
      try? data.write(to: url, options: .atomic)
    }
  }
}
