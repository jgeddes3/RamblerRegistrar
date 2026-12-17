import SwiftUI

// The registration countdown's faces (the Live Activity): the Lock Screen
// banner, and the pieces of the Dynamic Island. Plain SwiftUI, taking plain
// values, so the banner can be drawn by the preview script on a Mac;
// RegistrationLiveActivity.swift hands them the activity's data.
//
// Two states, and nothing in between: counting down, and open. The switch
// happens when the activity goes stale at the opening time.

/// A clock running down to the opening, drawn by the system. Once the
/// opening has passed the range would be empty, so it is pinned to zero.
struct RegistrationClock: View {
  let opensAt: Date

  var body: some View {
    let now = Date()
    Text(timerInterval: min(now, opensAt)...opensAt, countsDown: true)
      .monospacedDigit()
  }
}

struct RegistrationBanner: View {
  let termLabel: String
  let opensAt: Date
  let isEstimate: Bool
  let rows: [RegistrationRow]
  /// The window has opened.
  let isOpen: Bool
  let palette: Palette
  /// "10:00 AM", worked out by the caller in the phone's calendar.
  let opensAtText: String

  var body: some View {
    HStack(alignment: .top, spacing: 14) {
      VStack(alignment: .leading, spacing: 3) {
        Eyebrow(text: "\(termLabel) registration".uppercased(), color: palette.brand)
        if isOpen {
          Text("Open now")
            .font(.system(size: 30, weight: .semibold, design: .serif))
            .foregroundStyle(palette.ink)
            .lineLimit(1)
            .minimumScaleFactor(0.7)
          Text("Since \(opensAtText)")
            .font(.system(size: 13, weight: .medium))
            .foregroundStyle(palette.stone)
        } else {
          RegistrationClock(opensAt: opensAt)
            .font(.system(size: 30, weight: .semibold, design: .serif))
            .foregroundStyle(palette.ink)
            .lineLimit(1)
            .minimumScaleFactor(0.7)
          Text("Opens at \(opensAtText)")
            .font(.system(size: 13, weight: .medium))
            .foregroundStyle(palette.stone)
          if isEstimate {
            Text(RegistrationWords.estimateNote)
              .font(.system(size: 11))
              .foregroundStyle(palette.stone)
          }
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)

      if !rows.isEmpty {
        RegistrationClassList(rows: rows, palette: palette)
          .frame(maxWidth: .infinity, alignment: .leading)
      }
    }
    .padding(16)
  }
}

/// The class numbers to type into LOCUS, in the order to try them.
struct RegistrationClassList: View {
  let rows: [RegistrationRow]
  let palette: Palette

  var body: some View {
    VStack(alignment: .leading, spacing: 3) {
      ForEach(Array(rows.enumerated()), id: \.offset) { _, row in
        HStack(alignment: .firstTextBaseline, spacing: 6) {
          if !row.classNumber.isEmpty {
            Text(row.classNumber)
              .font(.system(size: 14, weight: .semibold))
              .monospacedDigit()
              .foregroundStyle(palette.ink)
          }
          Text(row.label)
            .font(.system(size: 12))
            .foregroundStyle(row.classNumber.isEmpty ? palette.ink : palette.stone)
            .lineLimit(1)
            .minimumScaleFactor(0.75)
        }
      }
    }
  }
}
