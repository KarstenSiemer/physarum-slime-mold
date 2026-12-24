// The same rules as gate.ts (order=sense only), in C for speed. check.ts compares the two run by run.
// clang -O3 -mcpu=native -ffp-contract=off -o <out> gate.c -lm
// Keys as in gate.ts: gate rows seeds seed0 steps dep win passes cov n0 food ss gmin. Also snap=<step,step,...> and
// snapdir=<folder>: writes the agents at these steps (one byte per cell: 0 wall, 1 open, 2 agent, 3 food, 4 agent on food).
// One line per run: row seed output agents first/first
#include <fcntl.h>
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>
#define PAD 4
#define MAXN 40000
typedef struct { double x, y, h; int m; } Agent;
static int W, H, N, nr, nroom, ns;
static int rects[4][4], rooms[5][2], starts[3][2], foodAt[2][2];
static uint8_t open_[MAXN];
static int occ[MAXN], food[2][200], nfood[2];
static Agent ag[MAXN], kids[MAXN];
static double Tb[MAXN], Cb[MAXN], ub[MAXN], dep[MAXN];
static int win = 7, passes = 1, cov = 9, n0 = 50, gmin = 1, gmax = 10, steps = 5000, seeds = 20, seed0 = 1;
static double depv = 5, foodv = 5100, ss = 1, decay = 1e-4, phi = 1e-3, r0 = 5.6;
static char gate[8] = "G1", rows[128] = "01,10,11", snap[256] = "", snapdir[1024] = ".";
static uint32_t st;
static double R(void) {
  st += 0x6d2b79f5u;
  uint32_t t = (st ^ (st >> 15)) * (1u | st);
  t = (t + (t ^ (t >> 7)) * (61u | t)) ^ t;
  return (t ^ (t >> 14)) / 4294967296.0;
}
static void setGate(void) {
  static const int g1r[3][4] = {{13, 19, 27, 148}, {53, 39, 67, 115}, {13, 63, 67, 77}}, g1o[4][2] = {{20, 18}, {60, 38}, {20, 148}, {60, 115}},
                   g1s[2][2] = {{20, 19}, {60, 39}}, g1f[2][2] = {{20, 148}, {60, 115}};
  static const int g2r[4][4] = {{13, 69, 119, 83}, {42, 17, 56, 83}, {88, 47, 102, 83}, {51, 69, 65, 150}},
                   g2o[5][2] = {{13, 76}, {49, 17}, {95, 48}, {119, 76}, {58, 151}}, g2s[3][2] = {{12, 79}, {47, 17}, {95, 48}},
                   g2f[2][2] = {{58, 152}, {120, 76}};
  if (!strcmp(gate, "G1")) {
    W = 79, H = 200, nr = 3, nroom = 4, ns = 2;
    memcpy(rects, g1r, sizeof g1r), memcpy(rooms, g1o, sizeof g1o), memcpy(starts, g1s, sizeof g1s), memcpy(foodAt, g1f, sizeof g1f);
  } else if (!strcmp(gate, "G2")) {
    W = 138, H = 168, nr = 4, nroom = 5, ns = 3;
    memcpy(rects, g2r, sizeof g2r), memcpy(rooms, g2o, sizeof g2o), memcpy(starts, g2s, sizeof g2s), memcpy(foodAt, g2f, sizeof g2f);
  } else exit(2);
  N = W * H;
  for (int q = 0; q < nr; q++)
    for (int y = rects[q][1]; y <= rects[q][3]; y++)
      for (int x = rects[q][0]; x <= rects[q][2]; x++) open_[y * W + x] = 1;
  for (int y = 0; y < H; y++)
    for (int x = 0; x < W; x++) {
      for (int q = 0; q < nroom; q++) {
        int a = x - rooms[q][0], b = y - rooms[q][1];
        if (a * a + b * b <= 10.4 * 10.4) open_[y * W + x] = 1;
      }
      for (int q = 0; q < 2; q++) {
        int a = x - foodAt[q][0], b = y - foodAt[q][1];
        if (a * a + b * b <= 4.4 * 4.4) food[q][nfood[q]++] = y * W + x;
      }
    }
}
// Row sums, then column sums, in the order of gate.ts, so that the rounding is the same. Edges and walls absorb.
static void mean(double *t) {
  const int r = (win - 1) / 2;
  const double k = 1.0 / (win * win);
  double in[256], s[256];
  memset(in, 0, sizeof in);
  for (int y = 0; y < H; y++) {
    memcpy(in + PAD, t + y * W, W * sizeof(double));
    double *o = ub + y * W;
    for (int x = 0; x < W; x++) o[x] = 0;
    for (int b = -r; b <= r; b++)
      for (int x = 0; x < W; x++) o[x] += in[PAD + x + b];
  }
  for (int y = 0; y < H; y++) {
    int a0 = y - r < 0 ? 0 : y - r, a1 = y + r > H - 1 ? H - 1 : y + r;
    for (int x = 0; x < W; x++) s[x] = 0;
    for (int a = a0; a <= a1; a++)
      for (int x = 0; x < W; x++) s[x] += ub[a * W + x];
    for (int x = 0; x < W; x++) t[y * W + x] = open_[y * W + x] ? s[x] * k : 0;
  }
}
static double rd(double x, double y) {
  int X = (int)floor(x), Y = (int)floor(y);
  if (X < 0 || Y < 0 || X >= W || Y >= H) return -1e30;
  int i = Y * W + X;
  return open_[i] ? Tb[i] + Cb[i] : -1e30;
}
static int count(int X, int Y, int w) {
  int n = 0, y0 = Y - w < 0 ? 0 : Y - w, y1 = Y + w > H - 1 ? H - 1 : Y + w, x0 = X - w < 0 ? 0 : X - w, x1 = X + w > W - 1 ? W - 1 : X + w;
  for (int y = y0; y <= y1; y++)
    for (int x = x0; x <= x1; x++) n += occ[y * W + x];
  return n;
}
static int onFood(int q) {
  for (int k = 0; k < nfood[q]; k++)
    if (occ[food[q][k]]) return 1;
  return 0;
}
static void snapshot(const char *row, int seed, int k) {
  char key[16], list[260], f[1400];
  sprintf(key, ",%d,", k), snprintf(list, sizeof list, ",%s,", snap);
  if (!strstr(list, key)) return;
  uint8_t b[MAXN];
  for (int i = 0; i < N; i++) b[i] = !open_[i] ? 0 : occ[i] ? 2 : 1;
  for (int q = 0; q < 2; q++)
    for (int j = 0; j < nfood[q]; j++) b[food[q][j]] += 2;
  snprintf(f, sizeof f, "%s/%s-%s-%d-%d.bin", snapdir, gate, row, seed, k);
  // Only the owner may change the file.
  int o = open(f, O_WRONLY | O_CREAT | O_TRUNC, 0644);
  FILE *h = o < 0 ? 0 : fdopen(o, "wb");
  if (!h) exit(3);
  fwrite(b, 1, N, h), fclose(h);
}
static void run(const char *row, int seed) {
  const double TAU = 6.283185307, A = M_PI / 4, SO = 5;
  st = (uint32_t)(seed * 7919 + (int)strtol(row, 0, 2) * 104729);
  memset(Tb, 0, sizeof Tb), memset(Cb, 0, sizeof Cb), memset(occ, 0, sizeof occ);
  int n = 0, first[2] = {-1, -1}, cr = (cov - 1) / 2;
  for (int q = 0; q < ns; q++) {
    if (row[q] != '1') continue;
    for (int c = 0, tries = 0; c < n0 && tries < 10000; tries++) {
      double d = r0 * sqrt(R()), a = R() * TAU, x = starts[q][0] + 0.5 + d * cos(a), y = starts[q][1] + 0.5 + d * sin(a);
      int i = (int)y * W + (int)x;
      if (!open_[i] || occ[i]) continue;
      ag[n++] = (Agent){x, y, R() * TAU, 0};
      occ[i] = 1, c++;
    }
  }
  snapshot(row, seed, 0);
  for (int k = 1; k <= steps; k++) {
    memset(dep, 0, sizeof dep);
    for (int i = n - 1; i > 0; i--) {
      int j = (int)(R() * (i + 1));
      Agent t = ag[i];
      ag[i] = ag[j], ag[j] = t;
    }
    for (int q = 0; q < n; q++) {
      Agent *a = ag + q;
      double F = rd(a->x + SO * cos(a->h), a->y + SO * sin(a->h)), L = rd(a->x + SO * cos(a->h - A), a->y + SO * sin(a->h - A)),
             Q = rd(a->x + SO * cos(a->h + A), a->y + SO * sin(a->h + A));
      if (F > L && F > Q) continue;
      if (F < L && F < Q) a->h += R() < 0.5 ? A : -A;
      else if (L < Q) a->h += A;
      else if (Q < L) a->h -= A;
    }
    for (int q = 0; q < n; q++) {
      Agent *a = ag + q;
      double x = a->x + ss * cos(a->h), y = a->y + ss * sin(a->h);
      int i = (int)floor(y) * W + (int)floor(x), j = (int)a->y * W + (int)a->x;
      if (x >= 0 && y >= 0 && x < W && y < H && open_[i] && (i == j || !occ[i])) {
        occ[j] = 0, occ[i] = 1;
        a->x = x, a->y = y, a->m = 1;
        dep[i] += depv;
      } else a->h = R() * TAU, a->m = 0;
    }
    if (k % 3 == 0) {
      int keep = 0, nk = 0;
      for (int q = 0; q < n; q++) {
        Agent a = ag[q];
        int X = (int)a.x, Y = (int)a.y;
        if (count(X, Y, 2) > 20) {
          occ[Y * W + X] = 0;
          continue;
        }
        ag[keep++] = a;
        if (!a.m) continue;
        int c = count(X, Y, 4), fr[9], nf = 0;
        if (c < gmin || c > gmax) continue;
        for (int dy = -1; dy <= 1; dy++)
          for (int dx = -1; dx <= 1; dx++) {
            int i = (Y + dy) * W + X + dx;
            if (X + dx >= 0 && X + dx < W && Y + dy >= 0 && Y + dy < H && open_[i] && !occ[i]) fr[nf++] = i;
          }
        if (!nf) continue;
        int c2 = fr[(int)(R() * nf)];
        occ[c2] = 1;
        double kx = c2 % W + R(), ky = c2 / W + R();
        kids[nk++] = (Agent){kx, ky, R() * TAU, 0};
      }
      memcpy(ag + keep, kids, nk * sizeof(Agent));
      n = keep + nk;
    }
    for (int i = 0; i < N; i++) Tb[i] += dep[i];
    for (int q = 0; q < 2; q++)
      for (int j = 0; j < nfood[q]; j++) {
        int i = food[q][j];
        Cb[i] += foodv * (count(i % W, i / W, cr) ? phi : 1);
      }
    for (int p = 0; p < passes; p++) mean(Tb), mean(Cb);
    for (int i = 0; i < N; i++) Tb[i] *= 1 - decay, Cb[i] *= 1 - decay;
    if (k % 50 == 0)
      for (int q = 0; q < 2; q++)
        if (first[q] < 0 && onFood(q)) first[q] = k;
    snapshot(row, seed, k);
    if (!n) break;
  }
  printf("%s %d %d%d %d %d/%d\n", row, seed, onFood(0), onFood(1), n, first[0], first[1]);
}
int main(int c, char **v) {
  for (int i = 1; i < c; i++) {
    char *e = strchr(v[i], '=');
    if (!e) return 2;
    *e++ = 0;
#define I(k, t) else if (!strcmp(v[i], k)) t = atoi(e)
#define D(k, t) else if (!strcmp(v[i], k)) t = atof(e)
#define S(k, t) else if (!strcmp(v[i], k)) snprintf(t, sizeof t, "%s", e)
    if (0) ;
    I("win", win); I("passes", passes); I("cov", cov); I("n0", n0); I("gmin", gmin); I("steps", steps); I("seeds", seeds); I("seed0", seed0);
    D("dep", depv); D("food", foodv); D("ss", ss);
    S("gate", gate); S("rows", rows); S("snap", snap); S("snapdir", snapdir);
    else return fprintf(stderr, "unknown key %s\n", v[i]), 2;
  }
  if ((win - 1) / 2 > PAD) return 2;
  setGate();
  for (char *p = strtok(rows, ","); p; p = strtok(0, ","))
    for (int s = 0; s < seeds; s++) run(p, seed0 + s);
}
