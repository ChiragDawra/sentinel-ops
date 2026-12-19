/**
 * Constant-velocity Kalman filter in 2D. State is [x, y, vx, vy] in
 * normalised frame units and units per second. The covariance is kept as a
 * full 4×4 matrix in a flat array; the measurement is position only.
 */
export class KalmanCV {
  /** State vector [x, y, vx, vy]. */
  readonly s = new Float64Array(4);
  /** Covariance, row-major 4×4. */
  readonly P = new Float64Array(16);

  constructor(
    x: number,
    y: number,
    /** Process noise: how hard the target can accelerate (units/s²). */
    private readonly accelNoise = 0.6,
    /** Measurement noise standard deviation (normalised units). */
    private readonly measNoise = 0.004,
  ) {
    this.s[0] = x;
    this.s[1] = y;
    const posVar = measNoise * measNoise;
    const velVar = 0.25; // velocity unknown at birth: up to ~half a frame per second
    this.P[0] = posVar;
    this.P[5] = posVar;
    this.P[10] = velVar;
    this.P[15] = velVar;
  }

  get x(): number {
    return this.s[0];
  }
  get y(): number {
    return this.s[1];
  }
  get vx(): number {
    return this.s[2];
  }
  get vy(): number {
    return this.s[3];
  }

  /** Advance the state by dt seconds. */
  predict(dt: number): void {
    if (dt <= 0) return;
    const s = this.s;
    s[0] += s[2] * dt;
    s[1] += s[3] * dt;

    // P = F P Fᵀ + Q, with F = [[1,0,dt,0],[0,1,0,dt],[0,0,1,0],[0,0,0,1]].
    const P = this.P;
    const Fp = new Float64Array(16);
    for (let c = 0; c < 4; c++) {
      Fp[0 * 4 + c] = P[0 * 4 + c] + dt * P[2 * 4 + c];
      Fp[1 * 4 + c] = P[1 * 4 + c] + dt * P[3 * 4 + c];
      Fp[2 * 4 + c] = P[2 * 4 + c];
      Fp[3 * 4 + c] = P[3 * 4 + c];
    }
    for (let r = 0; r < 4; r++) {
      P[r * 4 + 0] = Fp[r * 4 + 0] + dt * Fp[r * 4 + 2];
      P[r * 4 + 1] = Fp[r * 4 + 1] + dt * Fp[r * 4 + 3];
      P[r * 4 + 2] = Fp[r * 4 + 2];
      P[r * 4 + 3] = Fp[r * 4 + 3];
    }
    // Discrete white-noise acceleration model.
    const q = this.accelNoise * this.accelNoise;
    const dt2 = dt * dt;
    const dt3 = dt2 * dt;
    const dt4 = dt3 * dt;
    P[0] += (dt4 / 4) * q;
    P[5] += (dt4 / 4) * q;
    P[2] += (dt3 / 2) * q;
    P[8] += (dt3 / 2) * q;
    P[7] += (dt3 / 2) * q;
    P[13] += (dt3 / 2) * q;
    P[10] += dt2 * q;
    P[15] += dt2 * q;
  }

  /** Fold in a position measurement. */
  update(mx: number, my: number): void {
    const P = this.P;
    const r = this.measNoise * this.measNoise;
    // S = H P Hᵀ + R, where H picks out the position: S is the top-left 2×2.
    const s00 = P[0] + r;
    const s01 = P[1];
    const s10 = P[4];
    const s11 = P[5] + r;
    const det = s00 * s11 - s01 * s10;
    if (Math.abs(det) < 1e-18) return;
    const i00 = s11 / det;
    const i01 = -s01 / det;
    const i10 = -s10 / det;
    const i11 = s00 / det;
    // K = P Hᵀ S⁻¹ (4×2).
    const K = new Float64Array(8);
    for (let row = 0; row < 4; row++) {
      const p0 = P[row * 4 + 0];
      const p1 = P[row * 4 + 1];
      K[row * 2 + 0] = p0 * i00 + p1 * i10;
      K[row * 2 + 1] = p0 * i01 + p1 * i11;
    }
    const y0 = mx - this.s[0];
    const y1 = my - this.s[1];
    for (let row = 0; row < 4; row++) {
      this.s[row] += K[row * 2] * y0 + K[row * 2 + 1] * y1;
    }
    // P = (I - K H) P.
    const next = new Float64Array(16);
    for (let row = 0; row < 4; row++) {
      for (let c = 0; c < 4; c++) {
        next[row * 4 + c] = P[row * 4 + c] - K[row * 2] * P[0 * 4 + c] - K[row * 2 + 1] * P[1 * 4 + c];
      }
    }
    P.set(next);
  }

  /** Squared Mahalanobis distance of a measurement from the predicted position. */
  mahalanobis2(mx: number, my: number): number {
    const r = this.measNoise * this.measNoise;
    const s00 = this.P[0] + r;
    const s01 = this.P[1];
    const s11 = this.P[5] + r;
    const det = s00 * s11 - s01 * s01;
    if (det <= 0) return Infinity;
    const dx = mx - this.s[0];
    const dy = my - this.s[1];
    return (s11 * dx * dx - 2 * s01 * dx * dy + s00 * dy * dy) / det;
  }
}
