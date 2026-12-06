import {
  curvature as curvatureOf,
  windowMode, windowNominals, windowTolerance, windowPrefix, gauges,
} from './rack.mjs';
import { after, propagator, stability } from './phase.mjs';

const nearZero = 1e-12;

// Real three-segment HAH prefix, each half clock.  Nothing downstream may
// touch these steps: the only free variable is the final B duration t.
export function prefixMatrix(prefixSteps) {
  if (!Array.isArray(prefixSteps) || prefixSteps.length !== 3
    || prefixSteps.some((row, i) => row.mode !== windowPrefix[i])) {
    throw new Error('The time-window sheet needs the real HAH three-segment prefix untouched.');
  }
  return prefixSteps[2].matrix;
}

// M(t) = B(t) P: the later segment is left-multiplied onto the prefix.
export function periodMatrix(prefix, t, mode = windowMode) {
  if (!Number.isFinite(t) || t <= 0) throw new Error('A final phase needs a positive real duration.');
  return after(propagator(mode, t), prefix);
}

// For a restoring final gear k<0, B(t)=[c, s/w; k s/w, c], so
// trace(B(t)P) = (p00+p11) cos(wt) + (p10+k p01)/w sin(wt).
export function traceForm(prefix, mode = windowMode) {
  const curvature = curvatureOf(mode);
  if (curvature >= 0) throw new Error('Only restoring final gears admit the closed window trace form.');
  const rate = Math.sqrt(-curvature);
  const p00 = prefix[0];
  const p01 = prefix[1];
  const p10 = prefix[2];
  const p11 = prefix[3];
  const alpha = p00 + p11;
  const beta = (p10 + curvature * p01) / rate;
  return { curvature, rate, alpha, beta };
}

export function traceAt(form, t) {
  return form.alpha * Math.cos(form.rate * t) + form.beta * Math.sin(form.rate * t);
}

// Closed-interval extremum of |a cos(wt)+b sin(wt)|.  Every interior
// extremum is a stationary point of the trace (zero derivative); with
// phi=atan2(b,a) they sit at t_n=(phi+n*pi)/w, evaluated exactly, not on a
// grid, and then compared with both closed endpoints.
export function worstOnClosedInterval(prefix, lo, hi, mode = windowMode) {
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || hi < lo) {
    throw new Error('A marked window is a closed interval with two real boundary marks.');
  }
  const form = traceForm(prefix, mode);
  const { rate, alpha, beta } = form;
  const candidates = new Map();
  const consider = (t, kind) => {
    const point = {
      t, kind,
      trace: traceAt(form, t),
      ...stability(periodMatrix(prefix, t, mode)),
    };
    point.magnitude = Math.abs(point.trace);
    // Keep endpoint and stationary evidence separately even when a stationary
    // time coincides with a boundary within rounding tolerance.
    const key = `${t.toFixed(12)}:${kind}`;
    const kept = candidates.get(key);
    if (!kept || point.magnitude > kept.magnitude) candidates.set(key, point);
  };
  consider(lo, 'endpoint');
  consider(hi, 'endpoint');
  // Trace = alpha cos(wt)+beta sin(wt) = R cos(wt-phi), phi=atan2(beta,alpha).
  // Its extrema (the stationary points of both trace and |trace|) sit at
  // t_n = (phi + n*pi)/w; the zero crossings are pi/(2w) away and irrelevant
  // to a closed-interval maximum.
  if (Math.hypot(alpha, beta) > nearZero) {
    const base = Math.atan2(beta, alpha) / rate;
    const step = Math.PI / rate;
    const loN = (lo - base) / step;
    const hiN = (hi - base) / step;
    const nStart = Math.floor(Math.min(loN, hiN)) - 2;
    const nEnd = Math.ceil(Math.max(loN, hiN)) + 2;
    for (let n = nStart; n <= nEnd; n += 1) {
      const t = base + n * step;
      if (t >= lo - nearZero && t <= hi + nearZero) {
        consider(Math.min(hi, Math.max(lo, t)), 'stationary');
      }
    }
  }
  const points = [...candidates.values()]
    .sort((x, y) => y.magnitude - x.magnitude || x.t - y.t);
  const worst = points[0];
  return {
    window: [lo, hi], form, points,
    worstT: worst.t, worstTrace: worst.trace,
    worstMagnitude: worst.magnitude, worstStatus: worst.status,
  };
}

export function toleranceBand(nominal, tolerance = windowTolerance) {
  return [Math.max(0, nominal - tolerance), nominal + tolerance];
}

// Every real nominal final duration, scored on its whole closed error band.
export function windowOptions(prefixSteps, maxTotal, maxWorst, mode = windowMode) {
  if (!Number.isFinite(maxTotal) || maxTotal <= 0
    || !Number.isFinite(maxWorst) || maxWorst <= 0 || maxWorst >= 2) {
    throw new Error('Use a positive time cap and a worst-trace cap strictly below 2.');
  }
  const prefix = prefixMatrix(prefixSteps);
  const prefixTotal = prefixSteps.reduce((sum, row) => sum + row.period, 0);
  const options = windowNominals.map((nominal) => {
    const [lo, hi] = toleranceBand(nominal);
    const report = worstOnClosedInterval(prefix, lo, hi, mode);
    const total = prefixTotal + nominal;
    const violations = [];
    if (total > maxTotal) violations.push({ limit: 'total', value: total, cap: maxTotal });
    if (report.worstMagnitude > maxWorst) {
      violations.push({ limit: 'worst', value: report.worstMagnitude, cap: maxWorst });
    }
    return {
      nominal, band: [lo, hi], total,
      worstT: report.worstT, worstTrace: report.worstTrace,
      worstMagnitude: report.worstMagnitude, worstStatus: report.worstStatus,
      extrema: report.points,
      feasible: violations.length === 0, violations,
    };
  });
  const feasible = options.filter(row => row.feasible);
  const frontier = feasible.filter(row => !feasible.some(other =>
    (other.total < row.total && other.worstMagnitude <= row.worstMagnitude + 1e-10)
    || (other.total <= row.total && other.worstMagnitude < row.worstMagnitude - 1e-10)));
  const frontierWords = new Set(frontier.map(row => row.nominal));
  for (const row of options) row.pareto = frontierWords.has(row.nominal);
  return { prefixTotal, maxTotal, maxWorst, options, feasible, frontier };
}

export function gaugeMarks(kind) {
  if (!Object.hasOwn(gauges, kind)) throw new Error('Unknown time-window gauge.');
  return gauges[kind];
}

// Receiving inspection over the gauge's locally calibrated closed band.  The
// source box is always the real sealed four-segment piece; its first three
// rows must still be the untouched HAH prefix.
export function gaugeInspection(sealedRows, pressedT, kind, mode = windowMode) {
  if (!Array.isArray(sealedRows) || sealedRows.length !== 4) {
    throw new Error('The return ticket must carry the real pressed four-segment seal.');
  }
  if (sealedRows[3].period !== pressedT) {
    throw new Error('The pressed duration must agree with the real fourth row of the seal.');
  }
  const prefix = prefixMatrix(sealedRows.slice(0, 3));
  const marks = gaugeMarks(kind);
  const stable = stability(periodMatrix(prefix, pressedT, mode));
  const reasons = [];
  if (marks.hi === null) {
    reasons.push('Upper local mark is covered, so the closed band cannot be judged.');
  }
  if (pressedT < marks.lo || pressedT > (marks.hi ?? Infinity)) {
    reasons.push(`Real pressed duration ${pressedT} lies outside the marked local band.`);
  }
  let report = null;
  if (marks.hi !== null) {
    report = worstOnClosedInterval(prefix, marks.lo, marks.hi, mode);
    if (report.worstStatus === 'Growing') {
      reasons.push(`An interior real duration ${Number(report.worstT.toFixed(6))} has |trace| ${Number(report.worstMagnitude.toFixed(6))} > 2, so the band is not bounded.`);
    } else if (report.worstStatus === 'Boundary') {
      reasons.push(`The band reaches the |trace|=2 boundary at ${Number(report.worstT.toFixed(6))}; strict boundedness is not signed.`);
    }
  }
  const bounded = marks.hi !== null && report !== null && report.worstStatus === 'Bounded'
    && pressedT >= marks.lo && pressedT <= marks.hi;
  const pending = marks.hi === null;
  if (!bounded && !pending && reasons.length === 0) reasons.push('The marked band does not certify strict boundedness.');
  return {
    kind, serial: marks.serial, marks: { lo: marks.lo, hi: marks.hi },
    prefixWord: sealedRows.slice(0, 3).map(row => row.mode).join(''),
    pressedMode: sealedRows[3].mode,
    pressedT, pressedTrace: stable.trace, pressedStatus: stable.status,
    worst: report && {
      window: report.window, worstT: report.worstT, worstTrace: report.worstTrace,
      worstMagnitude: report.worstMagnitude, worstStatus: report.worstStatus, extrema: report.points,
    },
    status: pending ? 'Pending' : bounded ? 'Accepted' : 'Rejected',
    reasons,
  };
}
