// The rules of Closed rim in 3D, on the CPU. Included by run.c. Own code.
// Trail T on N^3 cells, wrapped. A step: agents read T, turn, move, are counted; then deposit, mean over 3x3x3, decay.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <stdint.h>
#include <omp.h>

typedef struct { float x, y, z, dx, dy, dz, fly; } Agent; // fly: steps of free flight left
typedef struct {
  int N, threads, init, ring, planar, crowd, order; long agents; uint64_t seed;
  float SA, RA, SO, SOa, SS, SSa, TT, LA, eta, dec, dep, rt, R0, pw, wide, jit, sat, blur, slow, rebirth, rbn, repel, repT, fly, fdep, fss, life; int leave, swap;
} Par;
static Par P = { .N = 128, .threads = 4, .init = 0, .ring = 6, .planar = 0, .crowd = 64, .agents = 300000, .seed = 1,
  .SA = 37, .RA = 35, .SO = 1, .SOa = 30, .SS = .3f, .SSa = 4.7f, .TT = 30, .LA = 5, .eta = .7f, .dec = .3f, .dep = 5,
  .rt = .06f, .R0 = .16f, .pw = 3, .wide = 0, .jit = 1, .sat = 0, .blur = 1, .slow = .004f, .rebirth = 0, .rbn = 40, .fly = 30, .fss = 1, .fdep = 1, .leave = 0 };
static float *T, *B, *S, *T2, *T4; // trail, work, slow memory of the trail, two coarser copies (2 and 4 cells)
static uint32_t *C;
static Agent *A, *A2;
static long steps_done;

static inline uint64_t mix(uint64_t z) { z += 0x9e3779b97f4a7c15ull; z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9ull;
  z = (z ^ (z >> 27)) * 0x94d049bb133111ebull; return z ^ (z >> 31); }
static inline float rnd(uint64_t *s) { *s += 0x9e3779b97f4a7c15ull; uint64_t z = *s; z = (z ^ (z >> 32)) * 0xd6e8feb86659fd93ull;
  z = (z ^ (z >> 32)) * 0xd6e8feb86659fd93ull; return (float)((z ^ (z >> 32)) >> 40) * (1.f / 16777216.f); }
static inline void sphere(uint64_t *s, float *d) { float z = 2 * rnd(s) - 1, a = 6.2831853f * rnd(s), r = sqrtf(fmaxf(0, 1 - z * z));
  d[0] = r * cosf(a); d[1] = r * sinf(a); d[2] = z; }
static inline int wr(int i, int n) { i %= n; return i < 0 ? i + n : i; }
static inline float wf(float x, float n) { x -= n * floorf(x / n); return x >= n ? 0 : x; }
static inline long cell(float x, float y, float z) { int N = P.N; // N is a power of two
  int m = N - 1; return ((long)((int)floorf(z) & m) * N + ((int)floorf(y) & m)) * N + ((int)floorf(x) & m); }

static void init_sim(void) {
  long n3 = (long)P.N * P.N * P.N;
  T = calloc(n3, 4); B = calloc(n3, 4); S = calloc(n3, 4); C = calloc(n3, 4);
  T2 = calloc(n3 / 8, 4); T4 = calloc(n3 / 64, 4);
  A = malloc(P.agents * sizeof(Agent)); A2 = malloc(P.agents * sizeof(Agent));
  uint64_t s = mix(P.seed * 7919);
  for (long i = 0; i < P.agents; i++) {
    float d[3]; sphere(&s, d); A[i].dx = d[0]; A[i].dy = d[1]; A[i].dz = d[2]; A[i].fly = 0;
    if (P.init == 0) { A[i].x = rnd(&s) * P.N; A[i].y = rnd(&s) * P.N; A[i].z = rnd(&s) * P.N; }
    else { float r = P.R0 * P.N * cbrtf(rnd(&s)); sphere(&s, d);
      A[i].x = P.N * .5f + r * d[0]; A[i].y = P.N * .5f + r * d[1]; A[i].z = P.N * .5f + r * d[2]; }
  }
}

// Sort the agents by blocks of 8 cells: only for speed.
static void sort_agents(void) {
  int nb = P.N / 8; long nk = (long)nb * nb * nb; uint32_t *h = calloc(nk + 1, 4);
#define KEY(a) (((long)((int)(a).z >> 3) * nb + ((int)(a).y >> 3)) * nb + ((int)(a).x >> 3))
  for (long i = 0; i < P.agents; i++) h[KEY(A[i]) + 1]++;
  for (long k = 0; k < nk; k++) h[k + 1] += h[k];
  for (long i = 0; i < P.agents; i++) A2[h[KEY(A[i])]++] = A[i];
  Agent *t = A; A = A2; A2 = t; free(h);
}

static inline float rd1(float x, float y, float z, uint64_t *s) {
  if (P.jit > 0) { x += (rnd(s) - .5f) * P.jit; y += (rnd(s) - .5f) * P.jit; z += (rnd(s) - .5f) * P.jit; }
  return T[cell(x, y, z)]; }
// A sensor. With wide > 0 the far sensor reads a mean over a block of about wide * distance cells.
static inline float sense(float x, float y, float z, float dist, uint64_t *s) {
  float v;
  float w = P.wide * dist;
  if (w < 1.5f) v = rd1(x, y, z, s);
  else { int n = P.N, l = w < 3 ? 1 : 2; const float *G = l == 1 ? T2 : T4; int m = (n >> l) - 1;
    float h = (float)(1 << l); if (P.jit > 0) { x += (rnd(s) - .5f) * h; y += (rnd(s) - .5f) * h; z += (rnd(s) - .5f) * h; }
    int cellX = ((int)floorf(x) >> l) & m, cellY = ((int)floorf(y) >> l) & m, cellZ = ((int)floorf(z) >> l) & m;
    v = G[((long)cellZ * (m + 1) + cellY) * (m + 1) + cellX]; }
  if (P.sat > 0) v = v / (1 + v / P.sat);          // a trail above sat draws no more
  if (P.repel > 0 && v > P.repT) v -= P.repel * (v - P.repT); // too thick a trail repels
  return v;
}
static inline float thick(float x, float y, float z, uint64_t *s) { float k = rd1(x, y, z, s) / P.TT; return k < 1 ? k : 1; }

static void step_sim(void) {
  if (P.swap > 0) { // the colony grows with few agents that fly out (big heads); later more fly out (no sheets)
    float x = (steps_done - P.swap) / 400.f; x = x < 0 ? 0 : x > 1 ? 1 : x; P.rebirth = .004f + .008f * x; P.rbn = 20 - 5 * x; }
  int N = P.N; long n3 = (long)N * N * N, n2 = (long)N * N;
  if (steps_done % 20 == 0) sort_agents();
  float cs = cosf(P.SA * M_PI / 180), sn = sinf(P.SA * M_PI / 180), cr = cosf(P.RA * M_PI / 180), sr = sinf(P.RA * M_PI / 180);
  omp_set_num_threads(P.threads);
#pragma omp parallel for schedule(static)
  for (long i = 0; i < n3; i++) C[i] = 0;
  long chunks = 256, per = (P.agents + chunks - 1) / chunks;
#pragma omp parallel for schedule(dynamic, 1)
  for (long c = 0; c < chunks; c++) {
    uint64_t s = mix(P.seed * 1000003 + steps_done * 257 + c * 0x10001);
    long e = (c + 1) * per; if (e > P.agents) e = P.agents;
    for (long i = c * per; i < e; i++) {
      Agent a = A[i];
      // A crowd breaks up: with a chance that grows with the trail above rbn, an agent 0 turns round, 1 flies out of the
      // tube in a straight line for a while, 2 begins anew at a random place.
      if (P.rebirth > 0 && a.fly <= 0) { float t = T[cell(a.x, a.y, a.z)]; if (t > P.rbn && rnd(&s) < P.rebirth * (t / P.rbn - 1)) {
        if (P.leave == 0) { a.dx = -a.dx; a.dy = -a.dy; a.dz = -a.dz; }
        else { float d[3]; sphere(&s, d); a.dx = d[0]; a.dy = d[1]; a.dz = d[2]; if (P.leave == 1) a.fly = P.fly * (.5f + rnd(&s)); else { a.x = rnd(&s) * N; a.y = rnd(&s) * N; a.z = rnd(&s) * N; } } } }
      if (P.life > 0 && rnd(&s) * P.life < 1) { float d[3]; sphere(&s, d); a.dx = d[0]; a.dy = d[1]; a.dz = d[2]; a.x = rnd(&s) * N; a.y = rnd(&s) * N; a.z = rnd(&s) * N; }
      if (a.fly > 0) { a.fly -= 1; a.x = wf(a.x + P.fss * a.dx, N); a.y = wf(a.y + P.fss * a.dy, N); a.z = wf(a.z + P.fss * a.dz, N); A[i] = a;
        if (rnd(&s) < P.fdep) __atomic_fetch_add(&C[cell(a.x, a.y, a.z)], 1, __ATOMIC_RELAXED); continue; }
      if (steps_done > 0) {
        float k = thick(a.x + P.LA * a.dx, a.y + P.LA * a.dy, a.z + P.LA * a.dz, &s);
        float so = P.SO + P.SOa * (P.pw == 3 ? k * k * k : powf(k, P.pw));
        // Two directions across the heading, turned by a random angle.
        float ux, uy, uz, sg = a.dz >= 0 ? 1 : -1, q = -1 / (sg + a.dz), b = a.dx * a.dy * q;
        ux = 1 + sg * a.dx * a.dx * q; uy = sg * b; uz = -sg * a.dx;
        float vx = b, vy = sg + a.dy * a.dy * q, vz = -a.dy;
        float ph = 6.2831853f * rnd(&s);
        float F = sense(a.x + so * a.dx, a.y + so * a.dy, a.z + so * a.dz, so, &s);
        int M = P.planar ? 2 : P.ring, best = -1, above = 0; float bv = -1e30f, angleBest = 0, bcx = 0, bcy = 0;
        for (int m = 0; m < M; m++) {
          float an = ph + 6.2831853f * m / M, ca = cosf(an), sa = sinf(an);
          float ox = ca * ux + sa * vx, oy = ca * uy + sa * vy, oz = ca * uz + sa * vz;
          float v = sense(a.x + so * (cs * a.dx + sn * ox), a.y + so * (cs * a.dy + sn * oy), a.z + so * (cs * a.dz + sn * oz), so, &s);
          if (v > F) above++;
          if (v > bv) { bv = v; best = m; angleBest = an; }
        }
        (void)best; (void)bcx; (void)bcy;
        if (above > 0) {
          if (above == M) { if (P.planar || P.order == 1) { angleBest = P.planar ? ph + (rnd(&s) < .5f ? 0 : 3.14159265f) : 6.2831853f * rnd(&s); } }
          float ca = cosf(angleBest), sa = sinf(angleBest), ox = ca * ux + sa * vx, oy = ca * uy + sa * vy, oz = ca * uz + sa * vz;
          a.dx = cr * a.dx + sr * ox; a.dy = cr * a.dy + sr * oy; a.dz = cr * a.dz + sr * oz;
          float l = 1 / sqrtf(a.dx * a.dx + a.dy * a.dy + a.dz * a.dz); a.dx *= l; a.dy *= l; a.dz *= l;
        }
        if (rnd(&s) < P.rt) { float d[3]; sphere(&s, d); a.dx = d[0]; a.dy = d[1]; a.dz = d[2]; }
      }
      float k = thick(a.x + P.LA * a.dx, a.y + P.LA * a.dy, a.z + P.LA * a.dz, &s);
      float ss = (P.SS + P.SSa * k) * (1 + P.eta * (2 * rnd(&s) - 1)); if (ss > 8) ss = 8;
      a.x = wf(a.x + ss * a.dx, N); a.y = wf(a.y + ss * a.dy, N); a.z = wf(a.z + ss * a.dz, N);
      A[i] = a;
      __atomic_fetch_add(&C[cell(a.x, a.y, a.z)], 1, __ATOMIC_RELAXED);
    }
  }
  float q[4096]; for (int n = 0; n < 4096; n++) q[n] = P.dep * (P.crowd ? (n <= 1 ? n : sqrtf(n < P.crowd ? n : P.crowd)) : n);
  float keep = (1 - P.dec), w1 = P.blur / 3, w0 = 1 - 2 * w1;
#pragma omp parallel
  {
    float *r = malloc(n2 * 4), *r2 = malloc(n2 * 4);
#pragma omp for schedule(static)
    for (int z = 0; z < N; z++) {
      float *t = T + z * n2; uint32_t *c = C + z * n2;
      for (long i = 0; i < n2; i++) r[i] = t[i] + q[c[i] < 4095 ? c[i] : 4095];
      for (int y = 0; y < N; y++) { float *p = r + y * N, *o = r2 + y * N;
        for (int x = 1; x < N - 1; x++) o[x] = w0 * p[x] + w1 * (p[x - 1] + p[x + 1]);
        o[0] = w0 * p[0] + w1 * (p[N - 1] + p[1]); o[N - 1] = w0 * p[N - 1] + w1 * (p[N - 2] + p[0]); }
      for (int y = 0; y < N; y++) { float *p = r2 + y * N, *u = r2 + ((y + 1) & (N - 1)) * N, *d = r2 + ((y - 1) & (N - 1)) * N, *o = B + z * n2 + y * N;
        for (int x = 0; x < N; x++) o[x] = w0 * p[x] + w1 * (u[x] + d[x]); }
    }
#pragma omp for schedule(static)
    for (int z = 0; z < N; z++) {
      float *p = B + z * n2, *u = B + ((z + 1) & (N - 1)) * n2, *d = B + ((z - 1) & (N - 1)) * n2, *o = T + z * n2, *sl = S + z * n2;
      for (long i = 0; i < n2; i++) { float v = keep * (w0 * p[i] + w1 * (u[i] + d[i])); v = v < 1e-5f ? 0 : v; o[i] = v; sl[i] += P.slow * (v - sl[i]); }
    }
    if (P.wide > 0) {
      int h = N / 2;
#pragma omp for schedule(static)
      for (int z = 0; z < h; z++) for (int y = 0; y < h; y++) for (int x = 0; x < h; x++) {
        float *p = T + ((long)2 * z * N + 2 * y) * N + 2 * x;
        T2[((long)z * h + y) * h + x] = .125f * (p[0] + p[1] + p[N] + p[N + 1] + p[n2] + p[n2 + 1] + p[n2 + N] + p[n2 + N + 1]); }
      int g = N / 4;
#pragma omp for schedule(static)
      for (int z = 0; z < g; z++) for (int y = 0; y < g; y++) for (int x = 0; x < g; x++) {
        float *p = T2 + ((long)2 * z * h + 2 * y) * h + 2 * x; long h2 = (long)h * h;
        T4[((long)z * g + y) * g + x] = .125f * (p[0] + p[1] + p[h] + p[h + 1] + p[h2] + p[h2 + 1] + p[h2 + h] + p[h2 + h + 1]); }
    }
    free(r); free(r2);
  }
  steps_done++;
}

static int set_par(const char *kv) {
  const char *e = strchr(kv, '='); if (!e) return 0; int n = e - kv; double v = atof(e + 1);
#define I(k) if (!strncmp(kv, #k, n) && strlen(#k) == (size_t)n) { P.k = v; return 1; }
  I(N) I(threads) I(init) I(ring) I(planar) I(crowd) I(order) I(agents) I(seed) I(SA) I(RA) I(SO) I(SOa) I(SS) I(SSa) I(TT) I(LA) I(eta)
  I(dec) I(dep) I(rt) I(R0) I(pw) I(wide) I(jit) I(sat) I(blur) I(slow) I(rebirth) I(rbn) I(repel) I(repT) I(fly) I(fdep) I(fss) I(leave) I(life) I(swap)
  return 0;
}
