// Flight units are u, seconds and radians. The standalone simulator also
// supports an unassisted laboratory setup with no speed limit.
export const flightConfig = Object.freeze({
  position: Object.freeze([0, 0, 0]),
  velocity: Object.freeze([0, 0, -.23]),
  stepHz: 120,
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
});
