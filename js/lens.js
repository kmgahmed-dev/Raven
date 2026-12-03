// Real-world camera/lens math.
export const SENSORS = {
  ff: { name: 'Full Frame (36×24)', w: 36, coc: 0.03 },
  s35: { name: 'Super 35 (24.9×14)', w: 24.89, coc: 0.025 },
  phone: { name: 'Phone main (≈9.8×7.3)', w: 9.8, coc: 0.008 },
};
export const ASPECTS = { '9:16': 9 / 16, '2:3': 2 / 3, '4:5': 4 / 5, '1:1': 1, '16:9': 16 / 9, '1.85:1': 1.85, '2.39:1': 2.39, '4:3': 4 / 3 };
export const FOCALS = [14, 18, 21, 24, 28, 32, 35, 40, 50, 65, 75, 85, 100, 135, 200];
export const STOPS = [1.4, 2, 2.8, 4, 5.6, 8, 11, 16];

export function aspectValue(a) { return ASPECTS[a] || 9 / 16; }

// Sensor long side = sensor width. Portrait frames rotate the sensor.
export function sensorDims(aspect, sensorKey = 'ff') {
  const S = (SENSORS[sensorKey] || SENSORS.ff).w;
  const a = aspectValue(aspect);
  return a >= 1 ? { w: S, h: S / a } : { w: S * a, h: S };
}
export function vFovDeg(focal, aspect, sensorKey) {
  const { h } = sensorDims(aspect, sensorKey);
  return 2 * Math.atan(h / (2 * focal)) * 180 / Math.PI;
}
export function hFovDeg(focal, aspect, sensorKey) {
  const { w } = sensorDims(aspect, sensorKey);
  return 2 * Math.atan(w / (2 * focal)) * 180 / Math.PI;
}

// Depth of field (metres).
export function dof(focal, fstop, focusM, sensorKey = 'ff') {
  const c = (SENSORS[sensorKey] || SENSORS.ff).coc;
  const f = focal / 1000, cc = c / 1000, s = Math.max(focusM, 0.05);
  const H = (f * f) / (fstop * cc) + f;
  const near = (H * s) / (H + (s - f));
  const far = s >= H ? Infinity : (H * s) / (H - (s - f));
  return { near, far, hyperfocal: H };
}

// Shot sizes: vertical frame height (m) covered at subject distance, for a ~1.75 m person.
export const SHOT_SIZES = {
  EWS: { name: 'Extreme wide', frame: h => h * 9, aim: 0.5 },
  WS: { name: 'Wide / establishing', frame: h => h * 3.2, aim: 0.5 },
  FS: { name: 'Full body', frame: h => h * 1.2, room: 0.06 },
  MWS: { name: 'Medium wide (cowboy)', frame: h => h * 0.75, room: 0.08 },
  MS: { name: 'Medium', frame: h => h * 0.56, room: 0.1 },
  MCU: { name: 'Medium close-up', frame: h => h * 0.38, room: 0.12 },
  CU: { name: 'Close-up', frame: h => h * 0.26, room: 0.17 },
  ECU: { name: 'Extreme close-up', frame: h => h * 0.11, room: -0.12 },
};

export function distanceForFrame(frameH, focal, aspect, sensorKey) {
  const v = vFovDeg(focal, aspect, sensorKey) * Math.PI / 180;
  return (frameH / 2) / Math.tan(v / 2);
}

// Classify how much of a person fills the frame, given visible fraction of height.
export function classifyShot(personFracOfFrame, headVisible, feetVisible) {
  if (personFracOfFrame < 0.12) return 'extreme wide shot';
  if (personFracOfFrame < 0.45) return 'wide shot';
  if (feetVisible && headVisible) return 'full-body shot';
  if (personFracOfFrame < 1.6) return 'medium-wide shot';
  if (personFracOfFrame < 2.3) return 'medium shot';
  if (personFracOfFrame < 3.5) return 'medium close-up';
  if (personFracOfFrame < 6) return 'close-up';
  return 'extreme close-up';
}

// Kelvin to linear-ish RGB (0..1) — Tanner Helland approximation.
export function kelvinRGB(k) {
  const t = k / 100;
  let r, g, b;
  if (t <= 66) { r = 255; g = 99.47 * Math.log(t) - 161.12; b = t <= 19 ? 0 : 138.52 * Math.log(t - 10) - 305.04; }
  else { r = 329.7 * Math.pow(t - 60, -0.1332); g = 288.12 * Math.pow(t - 60, -0.0755); b = 255; }
  const c = v => Math.min(255, Math.max(0, v)) / 255;
  return [c(r), c(g), c(b)];
}

// Approximate sun position for time-of-day (hours) with a simple arc. Returns degrees.
export function sunFromTime(hours, northOffsetDeg = 0) {
  const dayFrac = (hours - 6) / 12; // 6:00 sunrise, 18:00 sunset
  const el = Math.sin(Math.PI * Math.min(Math.max(dayFrac, -0.08), 1.08)) * 62;
  const az = 90 + dayFrac * 180 + northOffsetDeg; // east(90) → south(180) → west(270)
  return { az, el };
}
export function warmthForElevation(el) {
  if (el < 0) return 4000; // blue hour handled by ambient
  if (el < 6) return 2600;
  if (el < 15) return 3400;
  if (el < 30) return 4600;
  return 5600;
}
