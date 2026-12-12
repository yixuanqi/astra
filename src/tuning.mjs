// Flight units are u, seconds and radians. The standalone simulator also
// supports an unassisted laboratory setup with no speed limit.
export const flightConfig = Object.freeze({
  position: Object.freeze([0, 0, 0]),
  velocity: Object.freeze([0, 0, -.23]),
  stepHz: 120,
  frameLimit: .1,        // seconds accepted from one display frame
  scanSeconds: .8,
  scanHalfAngle: 22 * Math.PI / 180,
  assist: true,
  turnRate: 1.18,
  turnResponse: 14,       // exponential response in 1/s
  throttleResponse: 12,
  thrustAccel: 4.8,
  maxSpeed: 13,
  cruiseAccel: 11,
  cruiseSpeed: 76,
  cruiseResponse: 2.4,
  brakeAccel: 13,
  slowAccel: 5.4,
  fineBrakeAccel: .36,
  slowResponse: 1.65,
  strafeAccel: 4.2,
  guidedCorrection: .85,
  exploreCorrection: 2.2,
  approachHeight: 1.5,
  aimResponse: 4.2,
  levelResponse: 3.6,
  touchdownSpeed: .5,
});

export const recoveryConfig = Object.freeze({
  contact: .04,         // ship centre above a solid surface
  historySeconds: 120,
  sampleHz: 4,
  forecastSeconds: 8,
  clearance: 3,
  maxDistance: 32,       // only choose samples close to the incident
  trials: 8,             // bound the cost of predictive validation
  skimNormal: .55,
  skimSpeed: 8,
  hardNormal: 2.8,
  hardSpeed: 8,
  waterFriction: 1.4,   // velocity decay in 1/s
  iceFriction: .14,
  settleSpeed: .07,
});

export const mediumConfig = Object.freeze({
  airDrag: .32,
  cloudDrag: .16,
  gasDrag: 2.6,
  peakSeconds: .45,     // instrument decay after a brief crossing
  giantCloudTop: .9,
  ringDrag: .36,
  beltDrag: .026,
  beamAccel: .86,
  flowAccel: .48,
});
