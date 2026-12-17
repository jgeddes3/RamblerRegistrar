import CoreLocation
import ExpoModulesCore
import MapKit

// RamblerWalkRoutes — how long it takes to walk between two places,
// according to Apple Maps.
//
// The app's own walk times are a straight line stretched by 30%
// (commute-utils.js). Apple Maps knows the paths, the crossings and the
// lake, so its answer is the real one. walk-times.js asks once per pair of
// places and keeps the answer; this file only makes the request.
//
// It asks for the time and distance only (an "ETA" request), not the route
// itself, and it does not use the phone's location: both ends are passed in.
// The two coordinates go to Apple's servers, as any Maps request does.
//
// One function. It resolves { seconds, meters }, or nil when Apple Maps has
// no answer (no walking route, no network, too many requests). It never
// rejects: a missing answer just means the app keeps its estimate.
public class RamblerWalkRoutesModule: Module {
  public func definition() -> ModuleDefinition {
    Name("RamblerWalkRoutes")

    AsyncFunction("walkingEta") { (fromLat: Double, fromLon: Double, toLat: Double, toLon: Double, promise: Promise) in
      let from = CLLocationCoordinate2D(latitude: fromLat, longitude: fromLon)
      let to = CLLocationCoordinate2D(latitude: toLat, longitude: toLon)
      guard CLLocationCoordinate2DIsValid(from), CLLocationCoordinate2DIsValid(to) else {
        promise.resolve(nil)
        return
      }
      let request = MKDirections.Request()
      request.source = MKMapItem(placemark: MKPlacemark(coordinate: from))
      request.destination = MKMapItem(placemark: MKPlacemark(coordinate: to))
      request.transportType = .walking
      MKDirections(request: request).calculateETA { response, _ in
        guard let response = response, response.expectedTravelTime > 0 else {
          promise.resolve(nil)
          return
        }
        promise.resolve([
          "seconds": response.expectedTravelTime,
          "meters": response.distance,
        ])
      }
    }
    .runOnQueue(.main)
  }
}
