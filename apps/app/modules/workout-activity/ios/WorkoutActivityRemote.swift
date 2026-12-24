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
  static let store = ActivityStore(directory: directory) { snapshot in
    if #available(iOS 17.0, *) {
      await WorkoutActivityDriver.draw(snapshot)
    }
    await syncAlarm(snapshot)
  }

  static func syncAlarm(_ snapshot: ActivitySnapshot?) async {
    await RestAlarm.sync(snapshot, record: directory.appendingPathComponent("activity-alarm.json"))
  }

  public static func press(kind: String, sessionId: String, renderSeq: Int) async {
    let written = await store.press(kind: kind, sessionId: sessionId, renderSeq: renderSeq)
    if written {
      NotificationCenter.default.post(name: pressed, object: nil)
    }
  }
}
