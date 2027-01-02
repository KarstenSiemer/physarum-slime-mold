// The solver of the joined rules (flowCarry() of src/engine/flow-reference.ts) on the CPU with other steps, against the exact solution,
// on networks that the engine made, played back step by step.
//   clang -O3 -ffast-math -o playback playback.c
//   ./playback exact <state> <cut: none|x,y,r,step> <frames> <every>      writes <state>/exact-<cut>.bin
//   ./playback run   <state> <cut> <frames> <every> <name> key=value ...  one line of measures
#include <dispatch/dispatch.h>
#include <fcntl.h>
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
typedef float f4 __attribute__((ext_vector_type(4)));
typedef double d4 __attribute__((ext_vector_type(4)));
typedef int i4 __attribute__((ext_vector_type(4)));
#define AXIS 0.41421356237f
#define DIAG 0.29289321881f
#define GHOST 1e-5f
#define CAP 1000000
#define BANDS 48
#define DISH(w, h) (0.945 * ((w) < (h) ? (w) : (h)) / 2)
static int W, H, N, bx, by;
static float I0, LIMIT, SCALE;
static uint8_t *isopen, *work;
static float *G;             // the conductivity of each cell in this frame
static float (*gg)[4];       // conductance of the own edges, without the weight
static f4 *P, *P2, *Q;   // pressure, flux of own edges
static int *act; static int nact; static int bandAt[BANDS + 1];
static const float WT[4] = {AXIS, AXIS, DIAG, DIAG};
static int OFF[4];
typedef struct { int c; f4 sign; float much; } Site;
static Site site[4096]; static int nsite; static int nrole;
static int8_t *isSite;
static FILE *fr; static uint32_t *buf; static size_t bufcap;
static char dir[512];
// A new file that only its owner can read.
static FILE *create(const char *name) { int d = open(name, O_WRONLY | O_CREAT | O_TRUNC, 0600); return d < 0 ? 0 : fdopen(d, "wb"); }

static void *load(const char *name, size_t want) {
  char p[700]; snprintf(p, 700, "%s/%s", dir, name);
  FILE *f = fopen(p, "rb"); if (!f) { fprintf(stderr, "no %s\n", p); exit(1); }
  void *b = calloc(want, 1); size_t g = fread(b, 1, want, f); fclose(f);
  if (g != want) { fprintf(stderr, "%s: %zu of %zu\n", p, g, want); exit(1); }
  return b;
}
#define PAR(i, n) dispatch_apply(n, dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^(size_t i)
static float cutX = -1, cutY, cutR; static int cutStep = 1 << 30;

// The network of the next frame: what the solver builds from it (blocksAtWork(), the roots).
static int nextFrame(int t) {
  uint32_t h[3]; if (fread(h, 4, 3, fr) != 3) return 0;
  size_t n = h[0], r = h[1], m = h[2], all = 3 * n + 2 * r + m;
  if (all > bufcap) { bufcap = all * 2; buf = realloc(buf, bufcap * 4); }
  if (fread(buf, 4, all, fr) != all) return 0;
  const float *fb = (float *)buf;
  memset(G, 0, N * 4);
  for (size_t k = 0; k < n; k++) {
    int c = buf[k]; float x = c % W + .5f - cutX, y = c / W + .5f - cutY;
    if (t >= cutStep && x * x + y * y < cutR * cutR) continue;
    G[c] = fb[2 * n + k];
  }
  for (int i = 0; i < nsite; i++) isSite[site[i].c] = 0;
  nsite = 0;
  for (size_t k = 0; k < r; k++) {
    int code = (int)fb[3 * n + r + k]; Site s = {.c = buf[3 * n + k], .much = I0};
    for (int j = 0, c = code; j < 4; j++, c /= 3) s.sign[j] = c % 3 == 1 ? 1 : c % 3 == 2 ? -1 : 0;
    site[nsite++] = s;
  }
  nrole = nsite;
  for (size_t k = 0; k < m; k++) site[nsite++] = (Site){.c = buf[3 * n + 2 * r + k], .sign = -1, .much = 0.3f * I0};
  for (int i = 0; i < nsite; i++) isSite[site[i].c] = 1;
  memset(work, 0, bx * by);
  for (int c = 0; c < N; c++) if (G[c] > 0) {
    int x = c % W, y = c / W, X = x / 8, Y = y / 8, dx = x % 8 < 4 ? -1 : 1, dy = y % 8 < 4 ? -1 : 1;
    for (int b = 0; b < 2; b++) for (int a = 0; a < 2; a++) {
      int q = X + a * dx, s = Y + b * dy;
      if (q >= 0 && s >= 0 && q < bx && s < by) work[s * bx + q] = 1;
    }
  }
  nact = 0;
#define ON(x, y) ((x) >= 0 && (y) >= 0 && (x) < W && (y) < H && isopen[(y) * W + (x)] && work[(y) / 8 * bx + (x) / 8])
  for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) {
    int c = y * W + x; float *g = gg[c]; g[0] = g[1] = g[2] = g[3] = 0;
    if (!ON(x, y)) { P[c] = 0; for (int k = 0; k < 4; k++) Q[c * 4 + k] = 0; continue; }
    act[nact++] = c;
    int to[4] = {ON(x + 1, y), ON(x, y + 1), ON(x + 1, y + 1) && isopen[c + 1] && isopen[c + W], ON(x - 1, y + 1) && isopen[c - 1] && isopen[c + W]};
    for (int k = 0; k < 4; k++) {
      if (!to[k]) { Q[c * 4 + k] = 0; continue; }
      float a = G[c] + GHOST, b = G[c + OFF[k]] + GHOST; g[k] = 2 * a * b / (a + b);
    }
  }
  // Bands of whole rows, for the threads.
  bandAt[0] = 0;
  for (int b = 1; b <= BANDS; b++) { int i = (int)((long)nact * b / BANDS); while (i < nact && i > 0 && act[i] / W == act[i - 1] / W) i++; bandAt[b] = i; }
  return 1;
}

// ---- the variants
static int mix = 0, its = 16, its1 = -1, its1for = 0, skip = 1, packed = 0, coarse = 0;
static float cc = 0.002f, th = 0.56f, mm = 0, pw = 1, over = 1;
static float (*al)[4], (*ga)[4]; static float *rr;
static void weights(void) {
  PAR(b, BANDS) {
    for (int i = bandAt[b]; i < bandAt[b + 1]; i++) { int c = act[i];
      for (int k = 0; k < 4; k++) { float g = gg[c][k]; if (g == 0) { al[c][k] = ga[c][k] = 0; continue; }
        float s = pw == 1 ? sqrtf(g) : powf(g, pw / 2), y = cc * (s + mm * g); al[c][k] = g / (g + y); ga[c][k] = y * WT[k]; } }
  });
  PAR(b, BANDS) {
    for (int i = bandAt[b]; i < bandAt[b + 1]; i++) { int c = act[i], x = c % W; float s = 0;
      for (int k = 0; k < 4; k++) s += ga[c][k];
      if (x > 0) s += ga[c - 1][0];
      if (c >= W) { s += ga[c - W][1]; if (x > 0) s += ga[c - W - 1][2]; if (x < W - 1) s += ga[c - W + 1][3]; }
      rr[c] = s * th; }
  });
  PAR(b, BANDS) { for (int i = bandAt[b]; i < bandAt[b + 1]; i++) { int c = act[i]; for (int k = 0; k < 4; k++) ga[c][k] *= al[c][k]; } });
}
static inline f4 round22(f4 v) {
  float m = 0; for (int k = 0; k < 4; k++) m = fmaxf(m, fabsf(v[k]));
  uint32_t e; memcpy(&e, &m, 4); e >>= 23; if (e < 60) return 0;
  float up = ldexpf(1, 147 - (int)e), dn = ldexpf(1, (int)e - 147);
  for (int k = 0; k < 4; k++) v[k] = rintf(v[k] * up) * dn;
  return v;
}
static inline f4 offAt(const f4 *q, int c) {
  int x = c % W; f4 o = q[c * 4] + q[c * 4 + 1] + q[c * 4 + 2] + q[c * 4 + 3];
  if (x > 0) o -= q[(c - 1) * 4];
  if (c >= W) { o -= q[(c - W) * 4 + 1]; if (x > 0) o -= q[(c - W - 1) * 4 + 2]; if (x < W - 1) o -= q[(c - W + 1) * 4 + 3]; }
  return o;
}
static f4 level(const f4 *p) { f4 l = 0; for (int i = 0; i < nrole; i++) l += p[site[i].c]; return l / (nrole ? nrole : 1); }
static f4 given(const Site *s, f4 acc, f4 lev, float r) { // solved with the pressure of the cell
  f4 o; float inv = 1 / r, most = s->much * inv;
  for (int k = 0; k < 4; k++) { float rest = s->sign[k] * (acc[k] * inv - lev[k]), full = rest + most, part = (rest + most * LIMIT * SCALE) / (1 + most * SCALE);
    float there = rest >= LIMIT ? rest : full > LIMIT - 1 / SCALE ? part : full; o[k] = s->sign[k] * (there - rest) * r; }
  return o;
}
static void iterate(int n) {
  __block f4 lev = 0;
  for (int i = 0; i < n; i++) {
    if (i % 2 == 0) lev = level(P);
    PAR(b, BANDS) {
      for (int j = bandAt[b]; j < bandAt[b + 1]; j++) { int c = act[j]; f4 pc = P[c]; f4 *q = Q + c * 4;
        for (int k = 0; k < 4; k++) if (ga[c][k] > 0) q[k] = al[c][k] * q[k] + ga[c][k] * (pc - P[c + OFF[k]]); }
    });
    PAR(b, BANDS) {
      for (int j = bandAt[b]; j < bandAt[b + 1]; j++) { int c = act[j]; if (rr[c] == 0) { P2[c] = 0; continue; }
        if (isSite[c]) continue;
        P2[c] = P[c] - offAt(Q, c) / rr[c]; }
    });
    for (int j = 0; j < nsite; j++) { int c = site[j].c; if (rr[c] == 0) { P2[c] = 0; continue; } f4 acc = rr[c] * P[c] - offAt(Q, c); P2[c] = (acc + given(site + j, acc, lev, rr[c])) / rr[c]; }
    f4 *t = P; P = P2; P2 = t;
    if (packed) PAR(b, BANDS) { for (int j = bandAt[b] * 4; j < bandAt[b + 1] * 4; j++) Q[act[j / 4] * 4 + j % 4] = round22(Q[act[j / 4] * 4 + j % 4]); });
  }
}

// ---- the exact solution: conjugate gradients with the diagonal as the preconditioner, 4 lanes at once
static d4 *X, *Rz, *Z, *D, *A; static double *dg; static d4 srcOf[4096];
static d4 dotb(const d4 *a, const d4 *b2) { static d4 pq[BANDS]; PAR(b, BANDS) { d4 s = 0; for (int j = bandAt[b]; j < bandAt[b + 1]; j++) { int c = act[j]; s += a[c] * b2[c]; } pq[b] = s; }); d4 s = 0; for (int b = 0; b < BANDS; b++) s += pq[b]; return s; }
static void mul(const d4 *x, d4 *y) {
  PAR(b, BANDS) { for (int j = bandAt[b]; j < bandAt[b + 1]; j++) { int c = act[j], X0 = c % W; d4 s = 0, xc = x[c];
    for (int k = 0; k < 4; k++) if (gg[c][k] > 0) s += (double)(gg[c][k] * WT[k]) * (xc - x[c + OFF[k]]);
    if (X0 > 0 && gg[c - 1][0] > 0) s += (double)(gg[c - 1][0] * WT[0]) * (xc - x[c - 1]);
    if (c >= W) { if (gg[c - W][1] > 0) s += (double)(gg[c - W][1] * WT[1]) * (xc - x[c - W]);
      if (X0 > 0 && gg[c - W - 1][2] > 0) s += (double)(gg[c - W - 1][2] * WT[2]) * (xc - x[c - W - 1]);
      if (X0 < W - 1 && gg[c - W + 1][3] > 0) s += (double)(gg[c - W + 1][3] * WT[3]) * (xc - x[c - W + 1]); }
    y[c] = s; } });
}
static int cg(double tol) { // (L + diag extra) X = rhs; rhs in Rz, extra 1e-13 of the diagonal keeps a loose piece at rest
  PAR(b, BANDS) { for (int j = bandAt[b]; j < bandAt[b + 1]; j++) { int c = act[j], x = c % W; double s = 0;
    for (int k = 0; k < 4; k++) s += gg[c][k] * WT[k];
    if (x > 0) s += gg[c - 1][0] * WT[0];
    if (c >= W) { s += gg[c - W][1] * WT[1]; if (x > 0) s += gg[c - W - 1][2] * WT[2]; if (x < W - 1) s += gg[c - W + 1][3] * WT[3]; }
    dg[c] = s; } });
  d4 bn = 0;
  for (int i = 0; i < nsite; i++) { int c = site[i].c; if (dg[c] > 0) bn += srcOf[i] * srcOf[i] / dg[c]; }
  mul(X, A);
  PAR(b, BANDS) { for (int j = bandAt[b]; j < bandAt[b + 1]; j++) Rz[act[j]] = -A[act[j]]; });
  for (int i = 0; i < nsite; i++) Rz[site[i].c] += srcOf[i];
  PAR(b, BANDS) { for (int j = bandAt[b]; j < bandAt[b + 1]; j++) { int c = act[j]; Z[c] = dg[c] > 0 ? Rz[c] / dg[c] : 0; D[c] = Z[c]; } });
  d4 rz = dotb(Rz, Z); int it = 0;
  for (; it < 60000; it++) {
    int done = 1; for (int k = 0; k < 4; k++) if (rz[k] > tol * tol * bn[k]) done = 0;
    if (done) break;
    mul(D, A); d4 da = dotb(D, A), a; for (int k = 0; k < 4; k++) a[k] = da[k] > 0 ? rz[k] / da[k] : 0;
    PAR(b, BANDS) { for (int j = bandAt[b]; j < bandAt[b + 1]; j++) { int c = act[j]; X[c] += a * D[c]; Rz[c] -= a * A[c]; Z[c] = dg[c] > 0 ? Rz[c] / dg[c] : 0; } });
    d4 n = dotb(Rz, Z), be; for (int k = 0; k < 4; k++) be[k] = rz[k] > 0 ? n[k] / rz[k] : 0; rz = n;
    PAR(b, BANDS) { for (int j = bandAt[b]; j < bandAt[b + 1]; j++) { int c = act[j]; D[c] = Z[c] + be * D[c]; } });
  }
  return it;
}
// The pieces of the work area that touch each other: their sources must add to 0, else the limit of the foods counts. Reported only.
static double headOf(void) { d4 l = 0; double m = 0; for (int i = 0; i < nrole; i++) l += X[site[i].c]; l /= (double)(nrole ? nrole : 1);
  for (int i = 0; i < nrole; i++) for (int k = 0; k < 4; k++) if (site[i].sign[k]) m = fmax(m, site[i].sign[k] * (X[site[i].c][k] - l[k])); return m; }

// ---- a coarse correction: the block sums of what is missing in Kirchhoff's law, solved on blocks of 8 x 8 cells
// The same by V-cycles: each level has half the cells per side, a cell of it is 2 x 2 of the level before (sums of the edges between them).
typedef struct { int w, h; double (*g)[4]; double *d; d4 *x, *b, *r; } Lev;
static Lev lv[8]; static int nlev = 0, vcyc = 0, nu = 2; static double deep = 1, nth = 1;
static int oldest = 0; // `age`: the wall reads a lane only when its roles are this many steps old (settledLanes() in flow.ts)
static void levMul(Lev *l, d4 *out) { int o[4] = {1, l->w, l->w + 1, l->w - 1}, n = l->w * l->h; for (int b = 0; b < n; b++) out[b] = 0;
  for (int b = 0; b < n; b++) for (int k = 0; k < 4; k++) if (l->g[b][k] > 0) { d4 f = l->g[b][k] * (l->x[b] - l->x[b + o[k]]); out[b] += f; out[b + o[k]] -= f; } }
static void smooth(Lev *l, int n) { for (int i = 0; i < n; i++) { levMul(l, l->r); for (int b = 0; b < l->w * l->h; b++) if (l->d[b] > 0) l->x[b] += 0.7 / l->d[b] * (l->b[b] - l->r[b]); } }
static void vcycle(int i) { Lev *l = lv + i; if (i == nlev - 1) { smooth(l, 8); return; } Lev *m = l + 1; smooth(l, nu); levMul(l, l->r);
  for (int b = 0; b < m->w * m->h; b++) { m->b[b] = 0; m->x[b] = 0; }
  for (int b = 0; b < l->w * l->h; b++) m->b[b / l->w / 2 * m->w + b % l->w / 2] += l->b[b] - l->r[b];
  vcycle(i + 1); for (int b = 0; b < l->w * l->h; b++) l->x[b] += deep * m->x[b / l->w / 2 * m->w + b % l->w / 2]; smooth(l, nu); }
static void levels(double (*g)[4], const double *d) { static const int ox[4] = {1, 0, 1, -1}, oy[4] = {0, 1, 1, 1};
  if (!nlev) { int w = bx, h = by; for (;;) { Lev *l = lv + nlev++; l->w = w; l->h = h; int n = w * h; l->g = calloc(n, 32); l->d = calloc(n, 8); l->x = calloc(n, 32); l->b = calloc(n, 32); l->r = calloc(n, 32); if (w <= 4 || nlev == 8) break; w = (w + 1) / 2; h = (h + 1) / 2; } }
  memcpy(lv[0].g, g, bx * by * 32); memcpy(lv[0].d, d, bx * by * 8);
  for (int i = 1; i < nlev; i++) { Lev *l = lv + i, *f = l - 1; memset(l->g, 0, l->w * l->h * 32); memset(l->d, 0, l->w * l->h * 8);
    for (int b = 0; b < f->w * f->h; b++) for (int k = 0; k < 4; k++) if (f->g[b][k] > 0) { int x = b % f->w, y = b / f->w, X = x / 2, Y = y / 2, u = (x + ox[k]) / 2 - X, v = (y + oy[k]) / 2 - Y; if (!u && !v) continue; int q = Y * l->w + X, e = v == 0 ? 0 : u == 0 ? 1 : u > 0 ? 2 : 3; if (v == 0 && u < 0) q--; l->g[q][e] += f->g[b][k]; }
    int o[4] = {1, l->w, l->w + 1, l->w - 1}; for (int b = 0; b < l->w * l->h; b++) for (int k = 0; k < 4; k++) if (l->g[b][k] > 0) { l->d[b] += l->g[b][k]; l->d[b + o[k]] += l->g[b][k]; } } }
static d4 *cx, *cb, *cr, *cd2, *ca, *cz; static double (*cg4)[4]; static double *cdg;
static void coarseStep(void) {
  int n = bx * by; static const int ox[4] = {1, 0, 1, -1}, oy[4] = {0, 1, 1, 1};
  memset(cg4, 0, n * 32); memset(cb, 0, n * sizeof(d4)); memset(cx, 0, n * sizeof(d4)); memset(cdg, 0, n * 8);
  f4 lev = level(P);
  for (int j = 0; j < nact; j++) { int c = act[j], x = c % W, y = c / W, b = y / 8 * bx + x / 8; f4 o = offAt(Q, c); for (int k = 0; k < 4; k++) cb[b][k] -= o[k];
    for (int k = 0; k < 4; k++) if (gg[c][k] > 0) { int X0 = (x + ox[k]) / 8 - x / 8, Y0 = (y + oy[k]) / 8 - y / 8; if (!X0 && !Y0) continue;
      double g = gg[c][k] * WT[k]; int q = b, e; // the coarse edge, owned by the block that lies before the other
      if (Y0 == 0) { e = 0; if (X0 < 0) q = b - 1; } else e = X0 == 0 ? 1 : X0 > 0 ? 2 : 3;
      cg4[q][e] += g; } }
  for (int i = 0; i < nsite; i++) { int c = site[i].c, b = c / W / 8 * bx + c % W / 8; for (int k = 0; k < 4; k++) { float room = (LIMIT - site[i].sign[k] * (P[c][k] - lev[k])) * SCALE; room = room < 0 ? 0 : room > 1 ? 1 : room; cb[b][k] += (double)site[i].sign[k] * site[i].much * room; } }
  int co[4] = {1, bx, bx + 1, bx - 1};
  for (int b = 0; b < n; b++) for (int k = 0; k < 4; k++) if (cg4[b][k] > 0) { cdg[b] += cg4[b][k]; cdg[b + co[k]] += cg4[b][k]; }
  d4 rz = 0; for (int b = 0; b < n; b++) { cr[b] = cb[b]; cd2[b] = cdg[b] > 0 ? cr[b] / cdg[b] : 0; rz += cr[b] * cd2[b]; }
  d4 r0 = rz;
  if (vcyc) { levels(cg4, cdg); for (int b = 0; b < n; b++) { lv[0].b[b] = cb[b]; lv[0].x[b] = 0; } for (int i = 0; i < vcyc; i++) vcycle(0); for (int b = 0; b < n; b++) cx[b] = lv[0].x[b]; }
  for (int it = 0; it < coarse && !vcyc; it++) {
    for (int b = 0; b < n; b++) ca[b] = 0;
    for (int b = 0; b < n; b++) for (int k = 0; k < 4; k++) if (cg4[b][k] > 0) { d4 f = cg4[b][k] * (cd2[b] - cd2[b + co[k]]); ca[b] += f; ca[b + co[k]] -= f; }
    d4 da = 0, a, nn = 0, be; for (int b = 0; b < n; b++) da += cd2[b] * ca[b];
    for (int k = 0; k < 4; k++) a[k] = da[k] > 0 && rz[k] > 1e-12 * r0[k] ? rz[k] / da[k] : 0;
    for (int b = 0; b < n; b++) { cx[b] += a * cd2[b]; cr[b] -= a * ca[b]; cz[b] = cdg[b] > 0 ? cr[b] / cdg[b] : 0; nn += cr[b] * cz[b]; }
    for (int k = 0; k < 4; k++) be[k] = rz[k] > 0 && a[k] > 0 ? nn[k] / rz[k] : 0;
    rz = nn; for (int b = 0; b < n; b++) cd2[b] = cz[b] + be * cd2[b];
  }
  for (int j = 0; j < nact; j++) { int c = act[j], x = c % W, y = c / W, b = y / 8 * bx + x / 8;
    for (int k = 0; k < 4; k++) if (gg[c][k] > 0) { int b2 = (y + oy[k]) / 8 * bx + (x + ox[k]) / 8; if (b2 == b) continue; for (int l = 0; l < 4; l++) Q[c * 4 + k][l] += (double)over * gg[c][k] * WT[k] * (cx[b][l] - cx[b2][l]); } }
  for (int j = 0; j < nact; j++) { int c = act[j], b = c / W / 8 * bx + c % W / 8; for (int l = 0; l < 4; l++) P[c][l] += over * cx[b][l]; }
}

// A lane with new roles starts from the sum of the old lanes whose roles come nearest to the new ones (least squares), since
// the flow is linear in what the foods give. mix=2: from nothing.
static f4 oldSign[4096]; static int oldN = 0;
static void mixLanes(void) {
  int diff = 0;
  if (oldN == nrole) for (int k = 0; k < 4; k++) for (int i = 0; i < nrole; i++) if (oldSign[i][k] != site[i].sign[k]) diff |= 1 << k;
  if (diff) {
    double M[4][4], A0[4][4]; for (int i = 0; i < 4; i++) for (int j = 0; j < 4; j++) { A0[i][j] = i == j ? 1e-3 : 0; for (int s = 0; s < nrole; s++) A0[i][j] += (double)oldSign[s][i] * oldSign[s][j]; }
    for (int k = 0; k < 4; k++) { for (int j = 0; j < 4; j++) M[k][j] = k == j; if (!(diff >> k & 1)) continue;
      double a[4][5]; for (int i = 0; i < 4; i++) { for (int j = 0; j < 4; j++) a[i][j] = A0[i][j]; a[i][4] = 0; for (int s = 0; s < nrole; s++) a[i][4] += (double)oldSign[s][i] * site[s].sign[k]; }
      for (int i = 0; i < 4; i++) for (int r = 0; r < 4; r++) if (r != i) { double m = a[r][i] / a[i][i]; for (int j = 0; j < 5; j++) a[r][j] -= m * a[i][j]; }
      for (int j = 0; j < 4; j++) M[k][j] = mix == 2 ? 0 : a[j][4] / a[j][j]; if (getenv("MIX")) fprintf(stderr, "lane %d: %.2f %.2f %.2f %.2f\n", k, M[k][0], M[k][1], M[k][2], M[k][3]); }
    for (int j = 0; j < nact; j++) { int c = act[j]; f4 o, p = P[c]; for (int k = 0; k < 4; k++) o[k] = M[k][0] * p[0] + M[k][1] * p[1] + M[k][2] * p[2] + M[k][3] * p[3]; P[c] = o;
      for (int e = 0; e < 4; e++) { p = Q[c * 4 + e]; for (int k = 0; k < 4; k++) o[k] = M[k][0] * p[0] + M[k][1] * p[1] + M[k][2] * p[2] + M[k][3] * p[3]; Q[c * 4 + e] = o; } }
  }
  oldN = nrole; for (int i = 0; i < nrole; i++) oldSign[i] = site[i].sign;
}

// The flux through each cell with a tube (carriedFlux()), for the 4 lanes.
static void through(const f4 *q, f4 *out) {
  PAR(b, BANDS) { for (int j = bandAt[b]; j < bandAt[b + 1]; j++) { int c = act[j], x = c % W; f4 s = 0; out[c] = 0; if (!(G[c] > 0)) continue;
#define ADD(from, k, end) if (gg[from][k] > 0 && G[end] > 0) s += __builtin_elementwise_abs(q[(from) * 4 + k]);
    for (int k = 0; k < 4; k++) ADD(c, k, c + OFF[k])
    if (x > 0) ADD(c - 1, 0, c - 1)
    if (c >= W) { ADD(c - W, 1, c - W) if (x > 0) ADD(c - W - 1, 2, c - W - 1) if (x < W - 1) ADD(c - W + 1, 3, c - W + 1) }
    out[c] = 0.5f * s; } });
}

int main(int n, char **v) {
  if (n < 6) return 1;
  int exact = !strcmp(v[1], "exact"); strcpy(dir, v[2]); const char *cut = v[3]; int frames = atoi(v[4]), every = atoi(v[5]);
  char p[700]; snprintf(p, 700, "%s/meta.json", dir); FILE *f = fopen(p, "r"); char js[600] = {0}; fread(js, 1, 599, f); fclose(f);
  sscanf(strstr(js, "\"w\":"), "\"w\":%d,\"h\":%d", &W, &H); int first = 0; sscanf(strstr(js, "\"step\":"), "\"step\":%d", &first); int dish = strstr(js, "\"dish\"") != 0; N = W * H; bx = (W + 7) / 8; by = (H + 7) / 8;
  if (strcmp(cut, "none")) sscanf(cut, "%f,%f,%f,%d", &cutX, &cutY, &cutR, &cutStep);
  int o[4] = {1, W, W + 1, W - 1}; memcpy(OFF, o, sizeof o);
  float *u = load("uniform.f32", 28 * 4); I0 = u[0]; LIMIT = u[25]; SCALE = u[26];
  uint8_t *env = load("env.u8", N * 4); isopen = malloc(N);
  for (int c = 0; c < N; c++) { double d = hypot(c % W + .5 - W / 2., c / W + .5 - H / 2.); isopen[c] = env[c * 4] < 128 && !(dish && d > DISH(W, H)); }
  f4 *p0 = load("pressure.f32", (size_t)N * 16), *q0 = load("flux.f32", (size_t)N * 64);
#define NEW(x, k) x = calloc(k, sizeof *x)
  NEW(P, N); NEW(P2, N); NEW(Q, N * 4); NEW(G, N); NEW(gg, N); NEW(act, N); NEW(work, bx * by); NEW(isSite, N); NEW(al, N); NEW(ga, N); NEW(rr, N);
  memcpy(P, p0, (size_t)N * 16); memcpy(Q, q0, (size_t)N * 64);
  snprintf(p, 700, "%s/frames.bin", dir); fr = fopen(p, "rb");
  char ex[700]; snprintf(ex, 700, "%s/exact-%s.bin", dir, cut);
  f4 *T, *Te, *qe; NEW(T, N); NEW(Te, N); NEW(qe, N * 4);
  if (exact) {
    NEW(X, N); NEW(Rz, N); NEW(Z, N); NEW(D, N); NEW(A, N); NEW(dg, N); FILE *out = create(ex); f4 *S; NEW(S, N);
    for (int t = 1; t <= frames; t++) { if (!nextFrame(t)) break; if (t != 1 && t % every) continue;
      int it = 0; double head = 0; double room[4096][4]; for (int i = 0; i < nsite; i++) for (int k = 0; k < 4; k++) room[i][k] = 1;
      // The limit of the foods: solve, take the head of each food, give less, and again (only if a food comes near its limit).
      for (int turn = 0; turn < 40; turn++) {
        for (int i = 0; i < nsite; i++) for (int k = 0; k < 4; k++) srcOf[i][k] = (double)site[i].sign[k] * site[i].much * room[i][k];
        it += cg(1e-5); head = headOf(); if (head < LIMIT - 1 / SCALE) break;
        fprintf(stderr, "frame %d: a food is at its limit (%.0f), the exact solution here is not valid\n", t, head); break;
      }
      for (int c = 0; c < N; c++) for (int k = 0; k < 4; k++) S[c][k] = work[c / W / 8 * bx + c % W / 8] ? X[c][k] : 0;
      fwrite(S, 16, N, out);
      fprintf(stderr, "frame %d: %d cells, %d roles, %d fronts, %d iterations, head %.0f\n", t, nact, nrole, nsite - nrole, it, head);
    }
    return 0;
  }
  for (int i = 7; i < n; i++) { char *e = strchr(v[i], '='); float x = atof(e + 1);
#define KEY(s, var) if (!strncmp(v[i], s "=", sizeof s)) var = x; else
    KEY("its", its) KEY("c", cc) KEY("th", th) KEY("m", mm) KEY("pw", pw) KEY("its1", its1) KEY("for", its1for) KEY("pack", packed) KEY("coarse", coarse) KEY("over", over) KEY("skip", skip) KEY("mix", mix) KEY("v", vcyc) KEY("nu", nu) KEY("deep", deep) KEY("every", nth) KEY("age", oldest) { fprintf(stderr, "what is %s\n", v[i]); return 1; } }
  if (coarse) { int m = bx * by; NEW(cx, m); NEW(cb, m); NEW(cr, m); NEW(cd2, m); NEW(ca, m); NEW(cz, m); NEW(cg4, m); NEW(cdg, m); }
  FILE *in = fopen(ex, "rb"); f4 *S; NEW(S, N);
  double *m1, *m2; NEW(m1, N); NEW(m2, N); int *cnt; NEW(cnt, N); int samples = 0; double inst = 0, kirch = 0, kmax = 0, drop = 0, worst = 0, qmax = 0; int lastRole[4] = {0}; uint32_t hash[4] = {0}; long itsum = 0;
  char series[4000] = ""; int sl = 0; double *m3, vsnow = 0; NEW(m3, N);
  FILE *sv = getenv("SAVE") ? create(getenv("SAVE")) : 0, *vs = getenv("VS") ? fopen(getenv("VS"), "rb") : 0;
  if (mix) { float *m = load("memory.f32", (size_t)N * 16); for (int c = 0; c < N; c++) if (m[c * 4 + 3] > 0) { int code = (int)m[c * 4 + 3]; for (int j = 0; j < 4; j++, code /= 3) oldSign[oldN][j] = code % 3 == 1 ? 1 : code % 3 == 2 ? -1 : 0; oldN++; } free(m); }
  for (int t = 1; t <= frames; t++) { if (!nextFrame(t)) break;
    for (int k = 0; k < 4; k++) { uint32_t hs = 17; for (int i = 0; i < nrole; i++) hs = hs * 31 + site[i].c * 3 + (int)site[i].sign[k] + 1; if (hs != hash[k]) { lastRole[k] = t; hash[k] = hs; } }
    int fresh = 0; for (int k = 0; k < 4; k++) if (t > 1 && lastRole[k] > 1 && t - lastRole[k] < its1for) fresh = 1;
    int now = its1 > 0 && fresh ? its1 : its;
    if (nrole) { f4 s = P[site[0].c]; for (int j = 0; j < nact; j++) P[act[j]] -= s; }
    if (mix) mixLanes();
    if (t % skip == 0) { weights(); if (coarse && t % (int)nth == 0) coarseStep(); iterate(now); itsum += now; }
    if (t != 1 && t % every) continue;
    if (fread(S, 16, N, in) != (size_t)N) { fprintf(stderr, "the exact file ends at %d\n", t); break; }
    samples++;
    for (int j = 0; j < nact; j++) { int c = act[j]; for (int k = 0; k < 4; k++) qe[c * 4 + k] = gg[c][k] > 0 ? gg[c][k] * WT[k] * (S[c] - S[c + OFF[k]]) : 0; }
    through(Q, T); through(qe, Te);
    if (sv) fwrite(T, 16, N, sv);
    if (vs && fread(S, 16, N, vs) == (size_t)N) { double x = 0, y = 0; for (int c = 0; c < N; c++) for (int k = 0; k < 4; k++) { double was = S[c][k], off = T[c][k] - was; x += off * off; y += was * was; m3[c] += was * was / 4; } vsnow += sqrt(x / y); }
    double e2 = 0, s2 = 0, k2 = 0, dr = 0, de = 0;
    double reads[4], lanes = 0; for (int k = 0; k < 4; k++) lanes += reads[k] = (first + t - 1 + 75 * k) % 300 >= oldest;
    if (lanes == 0) { fprintf(stderr, "no lane is that old\n"); return 1; }
    for (int j = 0; j < nact; j++) { int c = act[j]; f4 d = offAt(Q, c); f4 de4 = offAt(qe, c);
      for (int k = 0; k < 4; k++) { double a = T[c][k], b = Te[c][k]; e2 += (a - b) * (a - b); s2 += b * b; m1[c] += a * a * reads[k] / lanes; m2[c] += b * b * reads[k] / lanes; double off = (d[k] - de4[k]) / I0; k2 += off * off; if (fabs(off) > kmax) kmax = fabs(off);
        for (int e = 0; e < 4; e++) { dr += G[c] > 0 && G[c + OFF[e]] > 0 ? fabs((double)gg[c][e] * WT[e] * (P[c][k] - P[c + OFF[e]][k])) : 0; de += G[c] > 0 && G[c + OFF[e]] > 0 ? fabs(qe[c * 4 + e][k]) : 0; }
        if (T[c][k] > qmax) qmax = T[c][k]; }
      cnt[c]++; }
    double e = sqrt(e2 / s2); inst += e; if (e > worst) worst = e; kirch += sqrt(k2 / 4); drop += dr / de;
    if (sl < 3900) sl += snprintf(series + sl, 4000 - sl, "%.3f ", e);
  }
  // What the walls read: the mean of Q^2 over the samples and the lanes, per cell. A tube lives while D = (Q / 2)^(4/3) >= 0.01, so Q >= 0.0632.
  double a = 0, b = 0, q1 = 0, q2 = 0; long live = 0, wake = 0, kill = 0; double qdead = 0, qdeadE = 0;
  for (int c = 0; c < N; c++) { if (cnt[c] < samples * 0.9 || !(G[c] > 0)) continue; double x = m1[c] / cnt[c], y = m2[c] / cnt[c];
    a += (sqrt(x) - sqrt(y)) * (sqrt(x) - sqrt(y)); b += y; q1 += x; q2 += y;
    int lx = x >= 0.004, ly = y >= 0.004; live += ly; wake += lx && !ly; kill += !lx && ly; if (!ly) { qdead += sqrt(x); qdeadE += sqrt(y); } }
  printf("%-26s its/step %5.1f | wall: rms %.4f bias %+.4f | wrong live %.2f%% wrong dead %.2f%% quiet Q x%.3f | now: mean %.3f worst %.3f | kirchhoff %.4f max %.3f | g*drop x%.3f | Qmax %.1f\n", v[6], (double)itsum / frames,
    sqrt(a / b), q1 / q2 - 1, 100. * wake / live, 100. * kill / live, qdead / qdeadE, inst / samples, worst, kirch / samples, kmax, drop / samples, qmax);
  if (vs) { double x = 0, y = 0, p1 = 0; for (int c = 0; c < N; c++) { if (cnt[c] < samples * 0.9 || !(G[c] > 0)) continue; double d = sqrt(m1[c]) - sqrt(m3[c]); x += d * d; y += m3[c]; p1 += m1[c]; } printf("   against today's solver: wall rms %.4f bias %+.4f, now mean %.3f\n", sqrt(x / y), p1 / y - 1, vsnow / samples); }
  if (sv) fclose(sv);
  if (getenv("SERIES")) printf("   %s\n", series);
  // The last state against the one of the engine.
  if (getenv("CHECK")) { snprintf(p, 700, "flux-%d.f32", frames); f4 *qq = load(p, (size_t)N * 64); double e = 0, s = 0; for (int i = 0; i < N * 4; i++) for (int k = 0; k < 4; k++) { e += pow(Q[i][k] - qq[i][k], 2); s += pow(qq[i][k], 2); } printf("   against the engine at frame %d: rms %.2e\n", frames, sqrt(e / s)); }
  return 0;
}
