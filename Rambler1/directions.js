// directions.js — PURE: a link that opens walking directions to a building
// in the phone's maps app.
//
// The app never asks for the phone's location. The maps app already has it,
// and starts the route from wherever the student is.

/**
 * place: { latitude, longitude } (a buildings row). os: Platform.OS.
 * -> a URL, or null when the place has no usable coordinates.
 * iOS opens Apple Maps on foot (dirflg=w). Android and web open Google Maps,
 * which Android hands to the installed app.
 */
export function walkingDirectionsUrl(place, os) {
  const lat = Number(place && place.latitude);
  const lon = Number(place && place.longitude);
  if (!place || place.latitude == null || place.longitude == null) return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const to = `${lat},${lon}`;
  if (os === 'ios') return `http://maps.apple.com/?daddr=${to}&dirflg=w`;
  return `https://www.google.com/maps/dir/?api=1&destination=${to}&travelmode=walking`;
}
