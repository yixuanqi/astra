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
  cruiseSpeed: 32,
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
  sampleHz: 2,
  forecastSeconds: 5,
  clearance: 2,
  historyAge: 3,
  preferredAge: 15,
  trials: 6,
  localHeight: 2.5,
  escapeSpeed: .35,
  safePeriapsis: 1,    // minimum local release altitude above nominal radius
  trimSpeed: 2,
  skimNormal: .5,
  skimMinimum: .35,
  skimSpeed: 6,
  hardNormal: 2,
  hardSpeed: 8,
  waterRetention: .72,
  iceRetention: .94,
  waterFriction: 1.6,   // velocity decay in 1/s
  iceFriction: .36,
  adhesion: 1.4,
  settleSpeed: .15,
  settleTicks: 24,
  reactionSeconds: 1.25,
  warningInterval: 12,
  warningRelease: .3,
  orbitTicks: 240,
  landedTicks: 120,
});

export const mediumConfig = Object.freeze({
  airHeight: .8,
  airDrag: .045,
  maxAirDrag: 3,
  gasDrag: .060,
  maxGasDrag: 4,
  peakSeconds: .45,     // instrument decay after a brief crossing
  giantCloudTop: .70,
  beamAccel: .86,
  flowAccel: .48,
});
