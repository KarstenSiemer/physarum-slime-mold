// Measures the look of a round colony on a dump of room.c or of joined/run.gpu.test.ts: ring, corners, edge, middle and
// net (ADR 0119). It was written for the check of the rim rules, before that check looked at its new runs.
//
//   cc -O2 -o research/worlds/out/look research/worlds/look.c -lm      (look.py builds and runs it)
//   research/worlds/out/look <dump.bin>
//
// It prints one line of JSON. All lengths are in cells. The colony is the ground at most 12 cells from cells with agents,
// holes filled, shrunk back by 12 cells. "Behind the edge" is the distance to its outside.
//
//   step, r    the step, and the radius of a circle of the same area
//   low        the outline against a circle, in % of the radius: 2 to 12 waves around it
//   lead       how much farther the colony reaches along the axes of the grid than along the diagonals, in %
//   straight   the longest straight piece of the outline, in degrees round the middle: the longest arc of the convex
//              hull that stays inside a strip of 1/75 of the radius. A circle gives 19, a circle with teeth about 30, a
//              square 90.
//   arc        the longest run of directions, in degrees, with a thick tube along the edge: trail above 25, wide enough
//              for a disc of radius 5, 10 to 140 cells deep, less than 35 degrees off the edge. 360 is a closed ring.
//   cover      the share of all directions with such a tube
//   edge, next the agents per cell of ground (holes count) 0 to 40 and 40 to 80 cells behind the edge
//   mid        the same within 0.35 of the radius from the middle
//   net        the share of the ground more than 80 cells behind the edge with trail above 2 and too thin for a disc of
//              radius 4
//   empty      the share of that ground more than 12 cells from any trail above 2
//   heads      round ends at the edge, per 1,000 cells of edge, with a half width from 5, from 8 and from 12 cells
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define MAX_SIDE 8192 // the largest side of a grid that a dump may have

typedef uint8_t Mask;
enum { PAD = 40, K = 1440 }; // the frame around a dump, and the directions of the outline
static int W, H;
static long cells;

/** Box means of half width r, `times` times. Outside the frame there is nothing. */
static float *box(const float *a, int r, int times) {
  float *o = malloc(cells * 4), *p = malloc(cells * 4);
  memcpy(p, a, cells * 4);
  for (int k = 0; k < times; k++) {
    for (int y = 0; y < H; y++) {
      const float *l = p + y * (long)W;
      double s = 0;
      for (int x = 0; x <= r; x++) s += l[x];
      for (int x = 0; x < W; x++) {
        o[y * (long)W + x] = s / (2 * r + 1);
        if (x + r + 1 < W) s += l[x + r + 1];
        if (x - r >= 0) s -= l[x - r];
      }
    }
    for (int x = 0; x < W; x++) {
      double s = 0;
      for (int y = 0; y <= r; y++) s += o[y * (long)W + x];
      for (int y = 0; y < H; y++) {
        p[y * (long)W + x] = s / (2 * r + 1);
        if (y + r + 1 < H) s += o[(y + r + 1) * (long)W + x];
        if (y - r >= 0) s -= o[(y - r) * (long)W + x];
      }
    }
  }
  free(o);
  return p;
}

/** The distance of each cell to the nearest cell where m is 0. */
static float *distance(const Mask *m) {
  float *d = malloc(cells * 4);
  int *v = malloc(W * sizeof(int));
  double *z = malloc((W + 1) * sizeof(double)), *f = malloc(W * sizeof(double));
  for (int x = 0; x < W; x++) {
    float l = 1e6;
    for (int y = 0; y < H; y++) d[y * (long)W + x] = l = m[y * (long)W + x] ? l + 1 : 0;
    l = 1e6;
    for (int y = H - 1; y >= 0; y--) {
      l = m[y * (long)W + x] ? l + 1 : 0;
      if (l < d[y * (long)W + x]) d[y * (long)W + x] = l;
    }
  }
  for (int y = 0; y < H; y++) {
    float *q = d + y * (long)W;
    for (int x = 0; x < W; x++) f[x] = (double)q[x] * q[x];
    int k = 0;
    v[0] = 0;
    z[0] = -1e30;
    z[1] = 1e30;
    for (int i = 1; i < W; i++) {
      double s;
      for (;; k--) {
        s = ((f[i] + (double)i * i) - (f[v[k]] + (double)v[k] * v[k])) / (2.0 * (i - v[k]));
        if (s > z[k] || k == 0) break;
      }
      if (s > z[k]) z[++k] = s;
      v[k] = i;
      z[k + 1] = 1e30;
    }
    k = 0;
    for (int x = 0; x < W; x++) {
      while (z[k + 1] < x) k++;
      q[x] = sqrt(f[v[k]] + (double)(x - v[k]) * (x - v[k]));
    }
  }
  free(v);
  free(z);
  free(f);
  return d;
}

/** The parts of m into which a disc of radius r fits. */
static Mask *opened(const Mask *m, float r) {
  float *d = distance(m);
  Mask *e = malloc(cells);
  for (long i = 0; i < cells; i++) e[i] = !(d[i] > r);
  float *g = distance(e);
  for (long i = 0; i < cells; i++) e[i] = g[i] <= r;
  free(d);
  free(g);
  return e;
}

static int byValue(const void *a, const void *b) {
  float x = *(float *)a, y = *(float *)b;
  return x < y ? -1 : x > y;
}

/** The longest straight piece of the outline R (from its middle), in steps of the K directions. */
static int straightPiece(const float *R, double mean) {
  static double hx[2 * K], hy[2 * K];
  static float hull[K];
  static int at[2 * K];
  int n = 0, far = 0;
  for (int a = 0; a < K; a++)
    if (R[a] > R[far]) far = a;
  for (int k = 0; k <= K; k++) { // the convex hull, in the order of the directions
    int a = (far + k) % K;
    double x = R[a] * cos(a * 2 * M_PI / K), y = R[a] * sin(a * 2 * M_PI / K);
    while (n >= 2 && (hx[n - 1] - hx[n - 2]) * (y - hy[n - 2]) - (hy[n - 1] - hy[n - 2]) * (x - hx[n - 2]) <= 0) n--;
    hx[n] = x;
    hy[n] = y;
    at[n++] = far + k;
  }
  for (int j = 0; j + 1 < n; j++)
    for (int k = at[j]; k < at[j + 1]; k++) {
      double q = k * 2 * M_PI / K, dx = hx[j + 1] - hx[j], dy = hy[j + 1] - hy[j];
      hull[k % K] = (hx[j] * dy - hy[j] * dx) / (cos(q) * dy - sin(q) * dx);
    }
  int best = 0;
  for (int a = 0; a < K; a++)
    for (int l = 40; l < K * .45; l += 4) {
      int e = (a + l) % K;
      double x0 = hull[a] * cos(a * 2 * M_PI / K), y0 = hull[a] * sin(a * 2 * M_PI / K);
      double dx = hull[e] * cos(e * 2 * M_PI / K) - x0, dy = hull[e] * sin(e * 2 * M_PI / K) - y0;
      double g = hypot(dx, dy), low = 0, high = 0;
      for (int k = 0; k <= l; k++) {
        int i = (a + k) % K;
        double z = ((hull[i] * cos(i * 2 * M_PI / K) - x0) * dy - (hull[i] * sin(i * 2 * M_PI / K) - y0) * dx) / g;
        low = fmin(low, z);
        high = fmax(high, z);
      }
      if (high - low <= mean / 75 && l > best) best = l;
    }
  return best;
}

int main(int count, char **args) {
  int h[8];
  FILE *f = count > 1 ? fopen(args[1], "rb") : 0;
  if (!f || fread(h, 4, 8, f) != 8) return fprintf(stderr, "usage: look <dump.bin>\n"), 1;
  int w = h[5], hh = h[6];
  if (w < 1 || hh < 1 || w > MAX_SIDE || hh > MAX_SIDE) return fprintf(stderr, "no dump: %s\n", args[1]), 1;
  W = w + 2 * PAD;
  H = hh + 2 * PAD;
  cells = (long)W * H;
  uint16_t *b = malloc(w * (long)hh * 2);
  float *n = calloc(cells, 4), *t = calloc(cells, 4); // agents and trail
  for (int part = 0; part < 2; part++) {
    if (fread(b, 2, w * (long)hh, f) != (size_t)(w * (long)hh)) return fprintf(stderr, "short dump\n"), 1;
    for (int y = 0; y < hh; y++)
      for (int x = 0; x < w; x++)
        (part ? t : n)[(y + PAD) * (long)W + x + PAD] = b[y * (long)w + x] * (part ? .005f : 1.f);
  }

  // The colony, and the cells behind its edge.
  Mask *m = malloc(cells), *out = calloc(cells, 1);
  float *blurred = box(n, 2, 1);
  for (long i = 0; i < cells; i++) m[i] = !(blurred[i] > .2f);
  float *d = distance(m);
  for (long i = 0; i < cells; i++) m[i] = d[i] <= 12;
  long *stack = malloc(cells * sizeof(long)), sp = 0;
  stack[sp++] = 0;
  out[0] = 1;
  while (sp) {
    long c = stack[--sp], x = c % W, y = c / W;
    long e[4] = {x ? c - 1 : -1, x < W - 1 ? c + 1 : -1, y ? c - W : -1, y < H - 1 ? c + W : -1};
    for (int k = 0; k < 4; k++)
      if (e[k] >= 0 && !m[e[k]] && !out[e[k]]) {
        out[e[k]] = 1;
        stack[sp++] = e[k];
      }
  }
  for (long i = 0; i < cells; i++) m[i] = !out[i];
  float *D = distance(m);
  double area = 0, cx = 0, cy = 0;
  for (long i = 0; i < cells; i++) {
    D[i] -= 12;
    if (D[i] > 0) {
      area++;
      cx += i % W;
      cy += i / W;
    }
  }
  cx /= area;
  cy /= area;
  double r = sqrt(area / M_PI);

  // The outline.
  static float R[K], smooth[K];
  for (int a = 0; a < K; a++) {
    double c = cos(a * 2 * M_PI / K), s = sin(a * 2 * M_PI / K);
    for (int q = 1; q < 3000; q++) {
      int x = cx + c * q, y = cy + s * q;
      if (x < 0 || y < 0 || x >= W || y >= H) break;
      if (D[y * (long)W + x] > 0) R[a] = q;
    }
  }
  double mean = 0, low = 0, axes = 0, diagonals = 0;
  int onAxis = 0, onDiagonal = 0;
  for (int a = 0; a < K; a++) {
    float v[25];
    for (int k = 0; k < 25; k++) v[k] = R[(a + k - 12 + K) % K];
    qsort(v, 25, 4, byValue);
    smooth[a] = v[12];
    mean += smooth[a] / K;
    int q = a % 360;
    if (q > 180) q = 360 - q;
    if (q <= 60) axes += smooth[a], onAxis++;
    if (q >= 120) diagonals += smooth[a], onDiagonal++;
  }
  for (int k = 2; k <= 12; k++) {
    double p = 0, q = 0;
    for (int a = 0; a < K; a++) {
      p += R[a] * cos(k * a * 2 * M_PI / K);
      q += R[a] * sin(k * a * 2 * M_PI / K);
    }
    p *= 2. / K / mean;
    q *= 2. / K / mean;
    low += (p * p + q * q) / 2;
  }

  // The direction of the tubes: the structure tensor of the trail. The way to the edge: the slope of D, smoothed.
  float *s = box(t, 2, 2), *xx = calloc(cells, 4), *yy = calloc(cells, 4), *xy = calloc(cells, 4);
  for (long i = 0; i < cells; i++) s[i] = log1p(s[i]);
  for (int y = 1; y < H - 1; y++)
    for (int x = 1; x < W - 1; x++) {
      long i = y * (long)W + x;
      float gx = s[i + 1] - s[i - 1], gy = s[i + W] - s[i - W];
      xx[i] = gx * gx;
      yy[i] = gy * gy;
      xy[i] = gx * gy;
    }
  float *X = box(xx, 5, 2), *Y = box(yy, 5, 2), *Z = box(xy, 5, 2), *slope = box(D, 20, 3);
  for (long i = 0; i < cells; i++) m[i] = t[i] > 25;
  Mask *thick = opened(m, 5);
  static int hits[720];
  for (int y = 1; y < H - 1; y++)
    for (int x = 1; x < W - 1; x++) {
      long i = y * (long)W + x;
      if (!thick[i] || D[i] < 10 || D[i] > 140) continue;
      double sum = X[i] + Y[i], split = sqrt((X[i] - Y[i]) * (X[i] - Y[i]) + 4 * Z[i] * Z[i]);
      double gx = slope[i + 1] - slope[i - 1], gy = slope[i + W] - slope[i - W], g = hypot(gx, gy);
      if (split < .4 * sum || g < 1e-3) continue;
      double q = .5 * atan2(2 * Z[i], X[i] - Y[i]) + M_PI / 2;
      if (fabs(cos(q) * gx + sin(q) * gy) / g < .5736) hits[(int)((atan2(y - cy, x - cx) / (2 * M_PI) + 1) * 720) % 720]++;
    }
  int covered = 0, longest = 0, run = 0, gap = 0;
  for (int a = 0; a < 720; a++) covered += hits[a] >= 4;
  for (int a = 0; a < 1440; a++) { // twice round, over gaps of up to 3 directions
    if (hits[a % 720] >= 4) {
      run += 1 + gap;
      gap = 0;
    } else if (++gap > 3) {
      run = gap = 0;
    }
    if (run > longest) longest = run;
  }

  // Heads: the largest half width of the plasm around, close to the edge.
  double rim = 0;
  for (long i = 0; i < cells; i++) {
    rim += D[i] > 0 && D[i] <= 1;
    m[i] = t[i] > 8;
  }
  float *half = distance(m);
  int heads[3] = {0};
  for (int y = 8; y < H - 8; y++)
    for (int x = 8; x < W - 8; x++) {
      long i = y * (long)W + x;
      float v = half[i];
      int most = v >= 5 && D[i] <= v + 14 && D[i] >= 0;
      for (int q = -8; q <= 8 && most; q++)
        for (int u = -8; u <= 8; u++) {
          long e = i + q * (long)W + u;
          int before = q < 0 || (q == 0 && u < 0); // of two equal cells the first one counts
          if (half[e] > v || (before && half[e] == v)) most = 0;
        }
      if (most) heads[v < 8 ? 0 : v < 12 ? 1 : 2]++;
    }

  // The plasm in bands, the net and the holes.
  for (long i = 0; i < cells; i++) m[i] = t[i] > 2;
  Mask *tubes = opened(m, 4), *bare = malloc(cells);
  for (long i = 0; i < cells; i++) bare[i] = !m[i];
  float *away = distance(bare);
  double band[2] = {0}, ground[2] = {0}, middle = 0, middleGround = 0, deep = 0, net = 0, empty = 0;
  for (long i = 0; i < cells; i++) {
    if (D[i] <= 0) continue;
    int p = D[i] / 40;
    if (p < 2) band[p] += n[i], ground[p]++;
    if (hypot(i % W - cx, i / W - cy) < .35 * r) middle += n[i], middleGround++;
    if (D[i] > 80) deep++, net += m[i] && !tubes[i], empty += away[i] > 12;
  }
  printf("{\"step\": %d, \"r\": %.0f, \"arc\": %.0f, \"cover\": %.2f, \"straight\": %.0f, \"low\": %.2f, \"lead\": %.1f, "
         "\"edge\": %.1f, \"next\": %.1f, \"mid\": %.2f, \"net\": %.3f, \"empty\": %.3f, "
         "\"heads\": [%.1f, %.1f, %.1f]}\n",
         h[2], r, fmin(360, longest / 2.), covered / 720., straightPiece(R, mean) * 360. / K, 100 * sqrt(low),
         100 * (axes / onAxis / (diagonals / onDiagonal) - 1), band[0] / ground[0], band[1] / ground[1],
         middle / middleGround, net / deep, empty / deep, 1000 * heads[0] / rim, 1000 * heads[1] / rim,
         1000 * heads[2] / rim);
  return 0;
}
