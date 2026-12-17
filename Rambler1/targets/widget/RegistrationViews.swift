import SwiftUI

// The registration widget's faces. Plain SwiftUI: the words come from
// _shared/RegistrationCountdown (tested there). One view per size:
//   RegistrationSmallView      Home Screen, small: the countdown
//   RegistrationMediumView     Home Screen, medium: adds the classes, with
//                              the class numbers LOCUS asks for
//   RegistrationLockView       Lock Screen, rectangular
//   RegistrationInlineView     Lock Screen, the line beside the date
// RegistrationWidget.swift picks between them.

/// "In 12 days", or in the last day a clock running down to the opening.
/// The clock is drawn by the system and keeps time without the widget
/// being reloaded.
private struct Countdown: View {
  let display: RegistrationDisplay
  let color: Color
  let size: CGFloat

  var body: some View {
    if let target = display.liveClockTarget {
      Text(target, style: .timer)
        .font(.system(size: size, weight: .semibold, design: .serif))
        .monospacedDigit()
        .foregroundStyle(color)
        .lineLimit(1)
        .minimumScaleFactor(0.6)
    } else {
      Text(display.headline)
        .font(.system(size: size, weight: .semibold, design: .serif))
        .foregroundStyle(color)
        .lineLimit(1)
        .minimumScaleFactor(0.6)
    }
  }
}

/// The left side of both Home Screen sizes.
private struct CountdownBlock: View {
  let display: RegistrationDisplay
  let palette: Palette

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      Eyebrow(text: display.eyebrow, color: palette.brand)
      Text(display.term)
        .font(.system(size: 12))
        .foregroundStyle(palette.stone)
        .lineLimit(1)
      Countdown(display: display, color: palette.ink, size: 26)
      Text(display.when)
        .font(.system(size: 12, weight: .medium))
        .foregroundStyle(palette.ink)
        .lineLimit(2)
        .minimumScaleFactor(0.85)
        .fixedSize(horizontal: false, vertical: true)
      if let note = display.estimateNote {
        Text(note)
          .font(.system(size: 11))
          .foregroundStyle(palette.stone)
          .lineLimit(1)
          .minimumScaleFactor(0.8)
      }
      Spacer(minLength: 0)
      Text(display.summary)
        .font(.system(size: 12, weight: .semibold))
        .foregroundStyle(display.summaryWarns ? palette.warning : palette.stone)
        .lineLimit(1)
        .minimumScaleFactor(0.75)
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
  }
}

struct RegistrationSmallView: View {
  let display: RegistrationWidgetDisplay
  let palette: Palette

  var body: some View {
    switch display {
    case .message(let title, let detail):
      MessageView(title: title, detail: detail, palette: palette)
    case .info(let d):
      CountdownBlock(display: d, palette: palette)
    }
  }
}

struct RegistrationMediumView: View {
  let display: RegistrationWidgetDisplay
  let palette: Palette
  /// How many classes fit beside the countdown.
  private let shown = 5

  var body: some View {
    switch display {
    case .message(let title, let detail):
      MessageView(title: title, detail: detail, palette: palette)
    case .info(let d):
      HStack(alignment: .top, spacing: 14) {
        CountdownBlock(display: d, palette: palette)
        Rectangle().fill(palette.hairline).frame(width: 1)
        VStack(alignment: .leading, spacing: 4) {
          Eyebrow(text: d.rows.isEmpty ? "CLASSES" : "IN THIS ORDER", color: palette.stone)
          if d.rows.isEmpty {
            Text("Add classes to your schedule and they are listed here, with their class numbers.")
              .font(.system(size: 12))
              .foregroundStyle(palette.stone)
              .fixedSize(horizontal: false, vertical: true)
          }
          ForEach(Array(d.rows.prefix(shown).enumerated()), id: \.offset) { _, row in
            HStack(alignment: .firstTextBaseline, spacing: 4) {
              // A mark for the ones that may be full, in a column of its own
              // so the class numbers line up whether or not a row has one.
              Group {
                if row.risk != nil {
                  Image(systemName: row.risk == "full" ? "exclamationmark.triangle.fill" : "exclamationmark.circle")
                    .font(.system(size: 9))
                    .foregroundStyle(palette.warning)
                    .accessibilityLabel(row.risk == "full" ? "Likely full by your window" : "May be full by your window")
                } else {
                  Color.clear
                }
              }
              .frame(width: 11, height: 11)
              // The class number is what gets typed into LOCUS: it leads.
              if !row.classNumber.isEmpty {
                Text(row.classNumber)
                  .font(.system(size: 13, weight: .semibold))
                  .monospacedDigit()
                  .foregroundStyle(palette.ink)
              }
              Text(row.label)
                .font(.system(size: 12))
                .foregroundStyle(row.classNumber.isEmpty ? palette.ink : palette.stone)
                .lineLimit(1)
                .minimumScaleFactor(0.75)
              Spacer(minLength: 0)
            }
          }
          if d.rows.count > shown {
            Text("+\(d.rows.count - shown) more")
              .font(.system(size: 11))
              .foregroundStyle(palette.stone)
          }
          Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
      }
    }
  }
}

/// Lock Screen, rectangular: one tint, so weight carries the order.
struct RegistrationLockView: View {
  let display: RegistrationWidgetDisplay

  var body: some View {
    switch display {
    case .message(let title, let detail):
      VStack(alignment: .leading, spacing: 1) {
        Text(title).font(.headline).lineLimit(1)
        Text(detail).font(.caption).lineLimit(2)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    case .info(let d):
      VStack(alignment: .leading, spacing: 1) {
        Text("\(d.term) registration").font(.caption).lineLimit(1).minimumScaleFactor(0.8)
        if let target = d.liveClockTarget {
          Text(target, style: .timer).font(.headline).monospacedDigit().lineLimit(1)
        } else {
          Text(d.headline).font(.headline).lineLimit(1)
        }
        Text(d.isEstimate ? "\(d.whenShort), estimate" : d.whenShort)
          .font(.caption)
          .lineLimit(1)
          .minimumScaleFactor(0.8)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    }
  }
}

/// Lock Screen, the single line beside the date.
struct RegistrationInlineView: View {
  let display: RegistrationWidgetDisplay

  var body: some View {
    switch display {
    case .message(let title, _):
      Text(title)
    case .info(let d):
      Text(d.inline)
    }
  }
}
