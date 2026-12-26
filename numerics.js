/* The bounded least-squares implementation follows SciPy's TRF method.

Copyright (c) 2001-2002 Enthought, Inc. 2003, SciPy Developers.
All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions
are met:

1. Redistributions of source code must retain the above copyright
   notice, this list of conditions and the following disclaimer.

2. Redistributions in binary form must reproduce the above
   copyright notice, this list of conditions and the following
   disclaimer in the documentation and/or other materials provided
   with the distribution.

3. Neither the name of the copyright holder nor the names of its
   contributors may be used to endorse or promote products derived
   from this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
"AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
*/
'use strict';

(function (root) {
  // Keep the long, typed-array loops separate from the five-element
  // parameter vectors. Accumulate each product in acquisition order.
  function sampleDot(a, b) {
    let sum = 0, i = 0;
    const end = a.length - 3;
    for (; i < end; i += 4) {
      sum += a[i] * b[i];
      sum += a[i + 1] * b[i + 1];
      sum += a[i + 2] * b[i + 2];
      sum += a[i + 3] * b[i + 3];
    }
    for (; i < a.length; i++) sum += a[i] * b[i];
    return sum;
  }
  function dot(a, b) {
    let sum = 0;
    for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
    return sum;
  }
  const norm = a => Math.sqrt(dot(a, a));
  const scale = (a, s) => a.map(value => value * s);
  const add = (a, b, s = 1) => a.map((value, i) => value + s * b[i]);

  // Left-looking Householder QR. Each column is transformed by the earlier
  // reflectors in order. While applying one reflector, accumulate the dot
  // product for the next, or the final norm, in the same sample order.
  function reduceColumns(columns, residual, scaling) {
    const n = columns.length, rows = residual.length - n;
    const weights = new Float64Array(n), diagonal = new Float64Array(n);
    for (let j = 0; j <= n; j++) {
      const target = j < n ? columns[j] : residual;
      const first = columns[0];
      let product = 0;
      if (j < n) {
        const factor = scaling[j];
        for (let i = 0; i < rows; i++) {
          target[i] *= factor;
          product += first[i] * target[i];
        }
        for (let i = rows; i < target.length; i++) product += first[i] * target[i];
      } else product = sampleDot(first, target);
      for (let k = 0; k < j; k++) {
        const reflector = columns[k], next = k + 1 === j ? target : columns[k + 1];
        if (!diagonal[k]) {
          product = sampleDot(next.subarray(k + 1), target.subarray(k + 1));
          continue;
        }
        const projection = weights[k] * product;
        target[k] -= projection * reflector[k];
        if (k + 1 === n) break; // Only the first n transformed residuals enter the model.
        product = 0;
        for (let i = k + 1; i < target.length; i++) {
          target[i] -= projection * reflector[i];
          product += next[i] * target[i];
        }
      }
      if (j === n) break;
      const length = Math.sqrt(product);
      if (!length) continue;
      diagonal[j] = target[j] < 0 ? length : -length;
      target[j] -= diagonal[j];
      const tail = target.subarray(j);
      weights[j] = 2 / sampleDot(tail, tail);
    }
    for (let j = 0; j < n; j++) {
      if (!diagonal[j]) continue;
      columns[j][j] = diagonal[j];
      columns[j].fill(0, j + 1, n);
    }
  }

  // One-sided Jacobi SVD of the small triangular factor.
  function spectrum(columns, residual, scaling) {
    reduceColumns(columns, residual, scaling);
    const n = columns.length;
    const vectors = Array.from({ length: n }, (_, j) => Array.from({ length: n }, (_, i) => +(i === j)));
    const matrix = columns.map(column => Array.from(column.subarray(0, n)));
    for (let sweep = 0; sweep < 50; sweep++) {
      let rotated = false;
      for (let i = 0; i < n - 1; i++) {
        for (let j = i + 1; j < n; j++) {
          const a = dot(matrix[i], matrix[i]);
          const b = dot(matrix[j], matrix[j]);
          const c = dot(matrix[i], matrix[j]);
          if (Math.abs(c) <= 4 * Number.EPSILON * Math.sqrt(a * b)) continue;
          const tau = (b - a) / (2 * c);
          const t = (tau < 0 ? -1 : 1) / (Math.abs(tau) + Math.hypot(1, tau));
          const cosine = 1 / Math.hypot(1, t);
          const sine = t * cosine;
          for (const basis of [matrix, vectors]) {
            const u = basis[i], v = basis[j];
            for (let k = 0; k < n; k++) {
              const x = u[k], y = v[k];
              u[k] = cosine * x - sine * y;
              v[k] = sine * x + cosine * y;
            }
          }
          rotated = true;
        }
      }
      if (!rotated) break;
    }
    return matrix.map((column, i) => ({
      vector: vectors[i],
      singular: norm(column),
      gradient: dot(column, residual)
    }));
  }

  function trustStep(components, radius, alpha, rows) {
    const values = components.map(({ singular }) => singular * singular);
    const gradients = components.map(({ gradient }) => gradient);
    const singulars = components.map(({ singular }) => singular);
    const rank = Math.min(...singulars) > Number.EPSILON * rows * Math.max(...singulars);
    const coordinate = damping => gradients.map((gradient, i) => -gradient / (values[i] + damping));
    const combine = coordinates => components[0].vector.map((_, k) =>
      components.reduce((sum, { vector }, i) => sum + vector[k] * coordinates[i], 0));
    if (rank) {
      const full = coordinate(0);
      if (norm(full) <= radius) return { direction: combine(full), alpha: 0 };
    }
    let upper = norm(gradients) / radius;
    let lower = 0;
    if (rank) {
      const full = coordinate(0);
      const length = norm(full);
      const derivative = -full.reduce((sum, value, i) => sum + value * value / values[i], 0) / length;
      lower = -(length - radius) / derivative;
    }
    for (let i = 0; i < 10; i++) {
      if (alpha < lower || alpha > upper || alpha === 0) {
        alpha = Math.max(.001 * upper, Math.sqrt(lower * upper));
      }
      const point = coordinate(alpha);
      const length = norm(point);
      const difference = length - radius;
      const derivative = -point.reduce((sum, value, j) => sum + value * value / (values[j] + alpha), 0) / length;
      if (difference < 0) upper = alpha;
      const shift = difference / derivative;
      lower = Math.max(lower, alpha - shift);
      alpha -= length * shift / radius;
      if (Math.abs(difference) < .01 * radius) break;
    }
    const point = coordinate(alpha);
    return { direction: combine(scale(point, radius / norm(point))), alpha };
  }

  function boundDistance(point, direction, upper) {
    return direction.map((value, i) => value > 0
      ? (upper[i] - point[i]) / value
      : value < 0 ? -point[i] / value : Infinity);
  }

  function modelStep(point, upper, scaling, gradient, components, direction, radius, theta) {
    const unscale = step => step.map((value, i) => value * scaling[i]);
    const curvature = (a, b) => components.reduce((sum, { vector, singular }) =>
      sum + singular ** 2 * dot(vector, a) * dot(vector, b), 0);
    const evaluate = step => dot(gradient, step) + .5 * curvature(step, step);
    const distances = boundDistance(point, unscale(direction), upper);
    const bound = Math.min(...distances);
    if (bound >= 1) return { direction, prediction: -evaluate(direction) };

    const atBound = scale(direction, bound);
    let best = scale(atBound, theta);
    let score = evaluate(best);
    function consider(origin, step, from, to) {
      if (!(from <= to)) return;
      const slope = dot(gradient, step) + curvature(origin, step);
      const bend = curvature(step, step);
      const distance = bend > 0 ? Math.max(from, Math.min(to, -slope / bend)) : slope < 0 ? to : from;
      const trial = add(origin, step, distance);
      const cost = evaluate(trial);
      if (cost < score) {
        best = trial;
        score = cost;
      }
    }

    const reflected = direction.map((value, i) => distances[i] === bound ? -value : value);
    const a = dot(reflected, reflected);
    const b = dot(atBound, reflected);
    const c = Math.min(0, dot(atBound, atBound) - radius * radius);
    const root = Math.sqrt(b * b - a * c);
    const toRadius = b > 0 ? -c / (b + root) : (root - b) / a;
    const toWall = Math.min(...boundDistance(add(point, unscale(atBound)), unscale(reflected), upper));
    const span = Math.min(toRadius, toWall);
    if (span > 0) consider(atBound, reflected, (1 - theta) * bound / span,
      toWall <= toRadius ? theta * toWall : toRadius);

    const descent = scale(gradient, -1);
    const descentRadius = radius / norm(descent);
    const descentWall = Math.min(...boundDistance(point, unscale(descent), upper));
    consider(point.map(() => 0), descent, 0, descentWall < descentRadius ? theta * descentWall : descentRadius);
    return { direction: best, prediction: -score };
  }

  function doubleExponential(t, [c, fast, slow, tau, multiplier]) {
    return c + slow * Math.exp(-t / tau) + fast * Math.exp(-t / (tau * multiplier));
  }

  // Coleman–Li bounded trust-region reflective least squares, with the same
  // starting point, bounds and stopping criteria as FPViz's original fit.
  function fitExponential(t, y, maximum) {
    return solveExponential(t, y, maximum);
  }

  function solveExponential(t, y, maximum, initial = null, analytic = false, limit = 1000) {
    const upper = [maximum, maximum, maximum, 36000, 1];
    let point = initial ? initial.slice() : [maximum / 2, maximum / 4, maximum / 4, 7500, .1];
    const n = point.length, rows = t.length;
    // Each iteration consumes the exponentials before overwriting their
    // columns with derivatives. The QR pass and trial steps can then use
    // those same buffers, even when the first trial step is rejected.
    const columns = Array.from({ length: n }, () => new Float64Array(rows + n));
    const residual = new Float64Array(rows + n);
    const fastExp = columns[1], slowExp = columns[2];
    function residualAt([c, fast, slow, tau, multiplier]) {
      const fastTau = tau * multiplier;
      let sum = 0;
      for (let i = 0; i < t.length; i++) {
        const time = -t[i];
        const slowValue = Math.exp(time / tau), fastValue = Math.exp(time / fastTau);
        slowExp[i] = slowValue;
        fastExp[i] = fastValue;
        const error = c + slow * slowValue + fast * fastValue - y[i];
        residual[i] = error;
        sum += error * error;
      }
      return .5 * sum;
    }
    const tolerance = 1e-8;
    let cost = residualAt(point);
    let radius, alpha = 0, evaluations = 1;

    while (evaluations < limit) {
      let gc = 0, gf = 0, gs = 0, gt = 0, gm = 0;
      if (analytic) {
        // Exact derivatives reuse the two exponentials from residualAt.
        const [, fast, slow, tau, multiplier] = point;
        const [constantCol,,, tauCol, multiplierCol] = columns;
        const fastTau = tau * multiplier;
        for (let i = 0; i < rows; i++) {
          const time = t[i], error = residual[i];
          const dFast = fastExp[i], dSlow = slowExp[i];
          const slowTerm = dSlow === 0 ? 0 : slow * dSlow * (time / tau);
          const fastTerm = dFast === 0 ? 0 : fast * dFast * (time / fastTau);
          const dTau = (slowTerm + fastTerm) / tau;
          const dMultiplier = fastTerm / multiplier;
          constantCol[i] = 1;
          tauCol[i] = dTau;
          multiplierCol[i] = dMultiplier;
          gc += error;
          gf += dFast * error;
          gs += dSlow * error;
          gt += dTau * error;
          gm += dMultiplier * error;
        }
        if (![gc, gf, gs, gt, gm].every(Number.isFinite)) throw Error('Non-finite fast-fit Jacobian.');
      } else {
        // Build all five finite-difference columns in one pass. Keep the
        // original expression and accumulation order for each parameter.
        const nearby = point.map((value, j) => {
          const step = Math.sqrt(Number.EPSILON) * Math.max(1, Math.abs(value));
          return value + (value + step > upper[j] ? -step : step);
        });
        const [dc, df, ds, dt, dm] = nearby.map((value, j) => value - point[j]);
        const [c, fast, slow, tau, multiplier] = point;
        const [c1, fast1, slow1, tau1, multiplier1] = nearby;
        const [constantCol, fastCol, slowCol, tauCol, multiplierCol] = columns;
        const shiftedTau = tau1 * multiplier, shiftedMultiplier = tau * multiplier1;
        for (let i = 0; i < rows; i++) {
          const time = -t[i], value = y[i], error = residual[i];
          const slowPart = slow * slowExp[i], fastPart = fast * fastExp[i];
          const dConstant = (c1 + slowPart + fastPart - value - error) / dc;
          const dFast = (c + slowPart + fast1 * fastExp[i] - value - error) / df;
          const dSlow = (c + slow1 * slowExp[i] + fastPart - value - error) / ds;
          const dTau = (c + slow * Math.exp(time / tau1) + fast * Math.exp(time / shiftedTau) - value - error) / dt;
          const dMultiplier = (c + slowPart + fast * Math.exp(time / shiftedMultiplier) - value - error) / dm;
          constantCol[i] = dConstant;
          fastCol[i] = dFast;
          slowCol[i] = dSlow;
          tauCol[i] = dTau;
          multiplierCol[i] = dMultiplier;
          gc += dConstant * error;
          gf += dFast * error;
          gs += dSlow * error;
          gt += dTau * error;
          gm += dMultiplier * error;
        }
      }
      const gradient = [gc, gf, gs, gt, gm];
      const distance = point.map((value, i) => gradient[i] < 0 ? upper[i] - value : gradient[i] > 0 ? value : 1);
      const optimum = Math.max(...gradient.map((value, i) => Math.abs(value * distance[i])));
      if (optimum < tolerance) return point;
      const scaling = distance.map(Math.sqrt);
      radius ??= norm(point.map((value, i) => value / scaling[i])) || 1;
      const scaledGradient = gradient.map((value, i) => value * scaling[i]);
      residual.fill(0, rows);
      for (let i = 0; i < n; i++) {
        const column = columns[i];
        column.fill(0, rows);
        column[rows + i] = Math.sqrt(Math.abs(gradient[i]));
      }
      const components = spectrum(columns, residual, scaling);

      while (evaluations < limit) {
        const candidate = trustStep(components, radius, alpha, rows);
        alpha = candidate.alpha;
        const step = modelStep(point, upper, scaling, scaledGradient, components,
          candidate.direction, radius, Math.max(.995, 1 - optimum));
        const delta = step.direction.map((value, i) => value * scaling[i]);
        const next = point.map((value, i) => {
          const proposed = value + delta[i];
          if (proposed <= 0) return Number.MIN_VALUE;
          if (proposed >= upper[i]) return upper[i] * (1 - Number.EPSILON / 2);
          return proposed;
        });
        const nextCost = residualAt(next);
        evaluations++;
        const length = norm(step.direction);
        if (!Number.isFinite(nextCost)) {
          radius = .25 * length;
          continue;
        }
        const improvement = cost - nextCost;
        const ratio = step.prediction > 0 ? improvement / step.prediction : +(step.prediction === 0 && improvement === 0);
        const converged = (improvement < tolerance * cost && ratio > .25)
          || norm(delta) < tolerance * (tolerance + norm(point));
        if (improvement > 0) {
          point = next;
          cost = nextCost;
        }
        if (converged) return point;

        const nextRadius = ratio < .25 ? .25 * length
          : ratio > .75 && length > .95 * radius ? 2 * radius : radius;
        alpha *= radius / nextRadius;
        radius = nextRadius;
        if (improvement > 0) break;
      }
    }
    throw Error('Optimal parameters not found: The maximum number of function evaluations is exceeded.');
  }

  // Coarse means are used only to initialize the original bounded model.
  // The second solve minimizes unweighted squared residuals on EVERY sample
  // of the selected fit window. Preserve the old path for short/failed fits.
  function fitExponentialResult(t, y, maximum, strategy = 'legacy') {
    const legacy = () => ({ parameters: fitExponential(t, y, maximum), solver: 'legacy' });
    if ((strategy !== 'fast' && strategy !== 'fast-prefix') || t.length < 8192) return legacy();
    const bins = 2048, bt = new Float64Array(bins), by = new Float64Array(bins);
    for (let j = 0; j < bins; j++) {
      const lo = Math.floor(j * t.length / bins), hi = Math.floor((j + 1) * t.length / bins);
      let x = 0, v = 0;
      for (let i = lo; i < hi; i++) { x += t[i]; v += y[i]; }
      bt[j] = x / (hi - lo);
      by[j] = v / (hi - lo);
    }
    let parameters;
    try {
      const initial = solveExponential(bt, by, maximum, null, true, 250);
      parameters = solveExponential(t, y, maximum, initial, true, 80);
      if (!parameters.every(Number.isFinite)) throw Error('Non-finite fast fit.');
    } catch {
      return legacy();
    }
    // Extrapolation beyond an early fit end is more sensitive to a poorly
    // identified slow component. Use the original starting point/solver
    // when the slow time constant exceeds the observed span, components
    // nearly coincide, or the fast component is shorter than a bin.
    if (strategy === 'fast-prefix') {
      const [, fast, slow, tau, multiplier] = parameters;
      const span = t[t.length - 1] - t[0], binSpan = span / bins;
      if (tau > span || multiplier > .95 || tau * multiplier < binSpan * 2 ||
          fast < maximum * 1e-5 || slow < maximum * 1e-5) return legacy();
    }
    return { parameters, solver: 'fast-v1' };
  }

  function quantile(sorted, fraction) {
    const index = (sorted.length - 1) * fraction;
    const lo = Math.floor(index), hi = Math.ceil(index);
    return sorted[lo] + (sorted[hi] - sorted[lo]) * (index - lo);
  }

  // Select a rank in a disposable typed buffer of finite readings.
  // Partition ties together (regular timestamps often have thousands).
  // Fall back to native sorting if the pivots do not narrow the search.
  function selectInPlace(values, k) {
    const n = values.length;
    if (n < 12) return values.sort()[k];
    let left = 0, right = n - 1, budget = 5 * n;
    while (left < right) {
      budget -= right - left + 1;
      if (budget < 0) {
        values.subarray(left, right + 1).sort();
        return values[k];
      }
      const pivot = values[(left + right) >> 1];
      let low = left, high = right, i = left;
      while (i <= high) {
        const value = values[i];
        if (value < pivot) {
          values[i++] = values[low];
          values[low++] = value;
        } else if (value > pivot) {
          values[i] = values[high];
          values[high--] = value;
        } else i++;
      }
      if (k < low) right = low - 1;
      else if (k > high) left = high + 1;
      else break;
    }
    return values[k];
  }

  function quantileInPlace(values, fraction) {
    const position = (values.length - 1) * fraction;
    const k = Math.ceil(position), upper = selectInPlace(values, k);
    if (position === k) return upper;
    // Selection leaves the next lower rank somewhere in the left partition.
    let lower = values[0];
    for (let i = 1; i < k; i++) lower = Math.max(lower, values[i]);
    return lower + (upper - lower) * (position - Math.floor(position));
  }

  const medianInPlace = values => quantileInPlace(values, .5);
  const median = values => medianInPlace(new Float64Array(values));
  function mean(values) {
    let sum = 0;
    for (let i = 0; i < values.length; i++) sum += values[i];
    return sum / values.length;
  }
  function ss(values, average) {
    let sum = 0;
    for (let i = 0; i < values.length; i++) sum += (values[i] - average) ** 2;
    return sum;
  }
  const sampleSD = (values, average) => Math.sqrt(ss(values, average) / (values.length - 1));

  function logGamma(x) {
    const coefficients = [
      676.5203681218851, -1259.1392167224028, 771.3234287776531, -176.6150291621406,
      12.5073432786869, -.13857109526572, 9.984369578019572e-6, 1.5056327351493116e-7
    ];
    const z = x - 1;
    const series = coefficients.reduce((sum, value, i) => sum + value / (z + i + 1), .9999999999998099);
    const t = z + 7.5;
    return .5 * Math.log(2 * Math.PI) + (z + .5) * Math.log(t) - t + Math.log(series);
  }

  // Modified Lentz continued fraction for the regularized incomplete beta.
  function betaFraction(x, a, b) {
    const guard = value => Math.abs(value) < 1e-300 ? 1e-300 : value;
    let c = 1, d = 1 / guard(1 - (a + b) * x / (a + 1)), product = d;
    for (let i = 1; i <= 250; i++) {
      const even = 2 * i;
      for (const term of [
        i * (b - i) * x / ((a + even - 1) * (a + even)),
        -(a + i) * (a + b + i) * x / ((a + even) * (a + even + 1))
      ]) {
        d = 1 / guard(1 + term * d);
        c = guard(1 + term / c);
        product *= c * d;
      }
      if (Math.abs(c * d - 1) < 1e-14) break;
    }
    return product;
  }

  function regularizedBeta(x, a, b) {
    if (x <= 0 || x >= 1) return x;
    const base = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log1p(-x));
    return x < (a + 1) / (a + b + 2)
      ? base * betaFraction(x, a, b) / a
      : 1 - base * betaFraction(1 - x, b, a) / b;
  }

  // LOWESS along reference amplitude, not recording time. Binned moments
  // bound the cost of local fits while every retained pair contributes.
  function lowess(reference, signal) {
    const n = reference.length, span = .4, passes = 2;
    const order = Uint32Array.from({length:n}, (_,i) => i).sort((a,b) => reference[a]-reference[b]);
    const x = Float64Array.from(order,i=>reference[i]), y = Float64Array.from(order,i=>signal[i]);
    const knots = [...new Set(Array.from({length:81}, (_,j)=>quantile(x,j/80)))];
    if (knots.length < 2) throw Error('LOWESS needs a varying reference.');
    const count = Math.min(400,n);
    const bins = Array.from({length:count}, (_,j)=>{
      const a=Math.floor(j*n/count), b=Math.floor((j+1)*n/count);
      return {a,b,center:mean(x.subarray(a,b))};
    });
    const kernels = knots.map(k=>{
      const distances = bins.map(b=>Math.abs(b.center-k));
      const sorted = distances.slice().sort((a,b)=>a-b);
      const radius = sorted[Math.floor(span*count)];
      // Tied amplitudes can put every neighbor exactly on the tricube
      // boundary. Give the nearest tied bins equal weight in that case.
      if (radius===sorted[0]) return distances.map(d=>Number(d===radius));
      return distances.map(d=>d===0 ? 1 : d>=radius ? 0 : (1-(d/radius)**3)**3);
    });
    const weights = new Float64Array(n).fill(1), residuals = new Float64Array(n);
    const fitted = new Float64Array(n), curve = new Array(knots.length);
    for (let pass=0;pass<=passes;pass++) {
      for (const bin of bins) {
        let w=0,sx=0,sy=0,xx=0,xy=0;
        for (let i=bin.a;i<bin.b;i++) {
          const v=weights[i];
          w+=v; sx+=v*x[i]; sy+=v*y[i]; xx+=v*x[i]*x[i]; xy+=v*x[i]*y[i];
        }
        Object.assign(bin,{w,sx,sy,xx,xy});
      }
      for (const [j,k] of knots.entries()) {
        let w=0,sx=0,sy=0,xx=0,xy=0;
        for (let i=0;i<count;i++) {
          const b=bins[i], v=kernels[j][i];
          w+=v*b.w; sx+=v*b.sx; sy+=v*b.sy; xx+=v*b.xx; xy+=v*b.xy;
        }
        // If robust weights drop the entire neighborhood, retain its previous fit.
        if (!w) {
          if (pass) continue;
          throw Error('Insufficient distinct reference values for LOWESS.');
        }
        const variance=xx-sx*sx/w;
        const slope=variance>Math.max(1e-15,1e-12*xx) ? (xy-sx*sy/w)/variance : 0;
        curve[j]=sy/w+slope*(k-sx/w);
        if (!Number.isFinite(curve[j])) throw Error('LOWESS fit is not finite.');
      }
      interpolate(x,knots,curve,false,0,fitted);
      if (pass===passes) break;
      for (let i=0;i<n;i++) residuals[i]=Math.abs(y[i]-fitted[i]);
      const scale=Math.max(1e-9,6*medianInPlace(residuals));
      for (let i=0;i<n;i++) weights[i]=Math.max(0,1-((y[i]-fitted[i])/scale)**2)**2;
    }
    const estimated=new Float64Array(n);
    for (let i=0;i<n;i++) estimated[order[i]]=fitted[i];
    return {estimated, model:{method:'lowess',span, robustPasses:passes, reference:knots, prediction:curve}};
  }

  function regression(x, y) {
    const xMean = mean(x), yMean = mean(y);
    let sx = 0, sy = 0, cross = 0;
    for (let i = 0; i < x.length; i++) {
      const dx = x[i] - xMean, dy = y[i] - yMean;
      sx += dx * dx;
      sy += dy * dy;
      cross += dx * dy;
    }
    if (sx === 0) throw Error('Cannot calculate a linear regression if all x values are identical');
    const slope = cross / sx;
    const r = sy === 0 ? 0 : Math.max(-1, Math.min(1, cross / Math.sqrt(sx * sy)));
    const df = x.length - 2;
    const complement = (1 - r + 1e-20) * (1 + r + 1e-20);
    const p = regularizedBeta(complement / (complement + r * r), df / 2, .5);
    return { slope, intercept: yMean - slope * xMean, r, p };
  }

  // Reuse an output buffer and shift a fixed time grid for event windows.
  function interpolate(query, x, y, outside = false, offset = 0, output = new Float64Array(query.length)) {
    const first = offset + query[0], last = x.length - 1;
    let lo = 1, hi = x.length - 1;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (x[mid] < first) lo = mid + 1;
      else hi = mid;
    }
    let right = lo;
    for (let j = 0; j < query.length; j++) {
      const q = offset + query[j];
      if (q < x[0] || q > x[last]) {
        output[j] = outside ? NaN : q < x[0] ? y[0] : y[last];
        continue;
      }
      while (right < last && x[right] < q) right++;
      const left = right - 1;
      output[j] = q === x[right] ? y[right] : y[left] + (q - x[left]) * ((y[right] - y[left]) / (x[right] - x[left]));
    }
    return output;
  }

  // Bilinear transform of analog Butterworth poles. Second-order sections
  // avoid the round-off from expanding nearly cancelling high-order coefficients.
  function butterworth(order, cutoff, rate) {
    const warp = Math.tan(Math.PI * cutoff / rate);
    const sections = [];
    if (order % 2) {
      const gain = warp / (1 + warp);
      sections.push({ a: [1, (warp - 1) / (warp + 1)], b: [gain, gain] });
    }
    for (let k = Math.floor(order / 2) - 1; k >= 0; k--) {
      const theta = Math.PI * (2 * k + 1) / (2 * order);
      const real = -warp * Math.sin(theta), imaginary = warp * Math.cos(theta);
      const denominator = (1 - real) ** 2 + imaginary ** 2;
      const gain = warp ** 2 / denominator;
      sections.push({
        a: [1, -2 * (1 - real ** 2 - imaginary ** 2) / denominator,
          ((1 + real) ** 2 + imaginary ** 2) / denominator],
        b: [gain, 2 * gain, gain]
      });
    }
    return { sections, order };
  }

  function zeroPhase(values, { sections, order }, output) {
    const edge = 3 * (order + 1);
    const last = values.length - 1;
    const extended = new Float64Array(values.length + 2 * edge);
    extended.set(values, edge);
    for (let i = 0; i < edge; i++) {
      extended[i] = 2 * values[0] - values[edge - i];
      extended[edge + values.length + i] = 2 * values[last] - values[last - i - 1];
    }
    function pass(start, stop, step) {
      for (const { a, b } of sections) {
        // Run the same delay equations in either direction, starting at
        // steady state. Keep the two delays of a biquad in local variables.
        const initial = extended[start];
        if (a.length === 3) {
          const [, a1, a2] = a, [b0, b1, b2] = b;
          let s1 = 0 + (b2 - a2) * initial;
          let s0 = s1 + (b1 - a1) * initial;
          for (let i = start; i !== stop; i += step) {
            const x = extended[i], y = b0 * x + s0;
            s0 = s1 + b1 * x - a1 * y;
            s1 = 0 + b2 * x - a2 * y;
            extended[i] = y;
          }
        } else {
          const state = new Float64Array(a.length - 1);
          for (let j = state.length - 1; j >= 0; j--) {
            state[j] = (state[j + 1] ?? 0) + (b[j + 1] - a[j + 1]) * initial;
          }
          for (let i = start; i !== stop; i += step) {
            const x = extended[i], y = b[0] * x + state[0];
            for (let j = 0; j < state.length; j++) state[j] = (state[j + 1] ?? 0) + b[j + 1] * x - a[j + 1] * y;
            extended[i] = y;
          }
        }
      }
    }
    pass(0, extended.length, 1);
    pass(extended.length - 1, -1, -1);
    if (!output) return extended.slice(edge, edge + values.length);
    output.set(extended.subarray(edge, edge + values.length));
    return output;
  }

  // The monotone stacks compute each peak's basin minima up to a higher sample.
  // Collapsing equal heights matches prominence searches that cross a peak of the same height.
  function basinMinima(values, start, end, reverse) {
    const minima = new Float64Array(end - start);
    const stack = [];
    for (let j = 0; j < minima.length; j++) {
      const i = reverse ? minima.length - 1 - j : j;
      const value = values[start + i];
      let minimum = value;
      while (stack.length && values[start + stack[stack.length - 1]] <= value) {
        minimum = Math.min(minimum, minima[stack.pop()]);
      }
      minima[i] = minimum;
      stack.push(i);
    }
    return minima;
  }

  function findPeaks(values, start, end, threshold) {
    const peaks = [];
    const left = basinMinima(values, start, end, false);
    const right = basinMinima(values, start, end, true);
    for (let i = start + 1; i < end - 1; i++) {
      const value = values[i];
      if (!(values[i - 1] < value)) continue;
      let plateau = i;
      while (plateau + 1 < end && values[plateau + 1] === value) plateau++;
      if (plateau + 1 < end && values[plateau + 1] < value) {
        const prominence = value - Math.max(left[i - start], right[plateau - start]);
        if (prominence >= threshold) peaks.push([Math.floor((i + plateau) / 2), prominence]);
      }
      i = plateau;
    }
    return peaks;
  }

  root.FPVizNumerics = {
    doubleExponential, fitExponential, fitExponentialResult, quantile, selectInPlace, quantileInPlace, median, medianInPlace, mean, ss, sampleSD, regression, lowess,
    interpolate, butterworth, zeroPhase, findPeaks
  };
  if (typeof module !== 'undefined') module.exports = root.FPVizNumerics;
})(globalThis);



