import AudioToolbox
import Foundation

// The door the buttons' intents come through (targets/workout-activity/_shared). The system runs
// a Live Activity intent in the app's process, with or without JavaScript: so everything a press
// does is done here, natively, and JavaScript is only told afterwards if it happens to be up.
public enum WorkoutActivityRemote {
  static let pressed = Notification.Name("LyftrWorkoutActivityPressed")

  static let directory: URL = {
    let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
      ?? FileManager.default.temporaryDirectory
    return base.appendingPathComponent("WorkoutActivity", isDirectory: true)
  }()

  // Every change of the snapshot comes through here, from the app or from a press with
  // JavaScript asleep: the card is redrawn and the alert at the end of the rest follows it.
  static let store = ActivityStore(directory: WorkoutActivityRemote.directory) { snapshot in
    if #available(iOS 17.0, *) {
      await WorkoutActivityDriver.draw(snapshot)
    }
    await WorkoutActivityRemote.syncAlarm(snapshot)
  }

  // Not waited for: the press returns, the alert follows in its own line (RestAlarm.follow).
  static func syncAlarm(_ snapshot: ActivitySnapshot?) async {
    await RestAlarm.follow(snapshot, record: alarmRecord)
  }

  static var alarmRecord: URL { directory.appendingPathComponent("activity-alarm.json") }

  static let movingFigure = Bundle.main.object(forInfoDictionaryKey: "LyftrActivityMovingFigure") as? Bool ?? false
  static let restLine = Bundle.main.object(forInfoDictionaryKey: "LyftrActivityRestLine") as? Bool ?? true
  static let pressHaptic = Bundle.main.object(forInfoDictionaryKey: "LyftrActivityPressHaptic") as? Bool ?? false

  public static func press(kind: String, sessionId: String, renderSeq: Int) async {
    // Two lines a press in the system's log: that it arrived, and what became of it and how
    // long that took. A press the card showed and this never saw did not reach the app.
    let started = Date()
    NSLog("LyftrPress %@ %d arrived", kind, renderSeq)
    let written = await store.press(kind: kind, sessionId: sessionId, renderSeq: renderSeq)
    NSLog("LyftrPress %@ %d %@ after %d ms", kind, renderSeq, written ? "taken" : "dropped", Int(Date().timeIntervalSince(started) * 1000))
    if written {
      // An experiment, off unless the build asks for it (app.config.js): the system's own
      // vibration, once for a press that was taken, never for one that was dropped. UIKit's
      // haptics work only with the app in front; whether this one is felt from the lock screen
      // only a real iPhone can tell.
      if pressHaptic { AudioServicesPlaySystemSound(kSystemSoundID_Vibrate) }
      NotificationCenter.default.post(name: pressed, object: nil)
    }
  }
}
