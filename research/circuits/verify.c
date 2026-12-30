// A second program for the gates. Its author had read gate.c, but wrote the kernel anew after SOURCES.md, 4 and 8: its own random
// numbers (splitmix64), its own mean, cover and count (all from sums over the lattice). It checks the final runs with new seeds.
// clang -O3 -mcpu=native -o <out> verify.c -lm          <out> key=value ...
// Keys: g (1|2) row seed0 seeds win passes cov dep n0 gmin ss at=<step,step,...>, and switches for controls:
// phi (what a covered food still gives, 1 = the cover does nothing), food (0 = no scent), weak (a weak food at each start that is
// used, as the paper has it), sync (1 = all agents move at once and draw lots for a cell, as in the app).
// One line per run: row seed step:output ... agents
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
enum { MW = 140, MH = 202, MA = MW * MH };
static int W, H, g = 1, seed0 = 1, seeds = 1, win = 7, passes = 1, cov = 9, n0 = 5, gmin = 1, sync_ = 0, nat = 0, at[8];
static double dep = 1, ss = 1, phi = 1e-3, food = 5100, weak = 0;
static char row[8] = "11";
static int isOpen[MH][MW], agentAt[MH][MW], foodAt[MH][MW], sum[MH + 1][MW + 1];
static double trail[MH][MW], add[MH][MW];
typedef struct { double x, y, a; int moved, tx, ty; double nx, ny; } Ag;
static Ag A[MA];
static int n;
static uint64_t z;
static double U(void) {
  uint64_t q = (z += 0x9E3779B97F4A7C15ull);
  q = (q ^ (q >> 30)) * 0xBF58476D1CE4E5B9ull, q = (q ^ (q >> 27)) * 0x94D049BB133111EBull;
  return ((q ^ (q >> 31)) >> 11) * 0x1.0p-53;
}
static int lo(int v) { return v < 0 ? 0 : v; }
static int hi(int v, int m) { return v > m ? m : v; }
static void sums(void) {
  for (int y = 0; y < H; y++)
    for (int x = 0, r = 0; x < W; x++) r += agentAt[y][x] > 0, sum[y + 1][x + 1] = sum[y][x + 1] + r;
}
static int block(int x, int y, int r) {
  int a = lo(x - r), b = lo(y - r), c = hi(x + r + 1, W), d = hi(y + r + 1, H);
  return sum[d][c] - sum[b][c] - sum[d][a] + sum[b][a];
}
static int now(int x, int y, int r) { // like block(), but with the births and deaths of this step so far
  int c = 0;
  for (int b = lo(y - r); b < hi(y + r + 1, H); b++)
    for (int a = lo(x - r); a < hi(x + r + 1, W); a++) c += agentAt[b][a] > 0;
  return c;
}
static void rect(int a, int b, int c, int d) {
  for (int y = b; y <= d; y++)
    for (int x = a; x <= c; x++) isOpen[y][x] = 1;
}
static void round_(int cx, int cy, double r, int f) {
  for (int y = 0; y < H; y++)
    for (int x = 0; x < W; x++)
      if (hypot(x - cx, y - cy) <= r) { if (f) foodAt[y][x] = f; else isOpen[y][x] = 1; }
}
static double smell(double x, double y) {
  int a = (int)floor(x), b = (int)floor(y);
  return a < 0 || b < 0 || a >= W || b >= H || !isOpen[b][a] ? -INFINITY : trail[b][a];
}
static void mean(void) {
  int r = win / 2;
  // Direct sums of columns, then of rows. No running difference: it would lose the weak tail of the scent to rounding.
  static double c[MH][MW];
  for (int y = 0; y < H; y++)
    for (int x = 0; x < W; x++) {
      double t = 0;
      for (int b = lo(y - r); b <= hi(y + r, H - 1); b++) t += trail[b][x];
      c[y][x] = t;
    }
  for (int y = 0; y < H; y++)
    for (int x = 0; x < W; x++) {
      if (!isOpen[y][x]) { trail[y][x] = 0; continue; }
      double t = 0;
      for (int a = lo(x - r); a <= hi(x + r, W - 1); a++) t += c[y][a];
      trail[y][x] = t / (win * win);
    }
}
static void put(double x, double y) { A[n++] = (Ag){.x = x, .y = y, .a = U() * 2 * M_PI}, agentAt[(int)y][(int)x] = 1; }
static void run(int seed) {
  static const int st1[2][2] = {{20, 19}, {60, 39}}, st2[3][2] = {{12, 79}, {47, 17}, {95, 48}};
  int ns = g == 1 ? 2 : 3;
  z = (uint64_t)seed * 0xD1342543DE82EF95ull ^ (uint64_t)strtol(row, 0, 2) << 48;
  memset(trail, 0, sizeof trail), memset(agentAt, 0, sizeof agentAt), n = 0;
  for (int q = 0; q < ns; q++)
    for (int c = 0; row[q] == '1' && c < n0;) {
      const int *p = g == 1 ? st1[q] : st2[q];
      double x = p[0] + 0.5 + (U() * 2 - 1) * 5.6, y = p[1] + 0.5 + (U() * 2 - 1) * 5.6;
      if (hypot(x - p[0] - 0.5, y - p[1] - 0.5) > 5.6 || !isOpen[(int)y][(int)x] || agentAt[(int)y][(int)x]) continue;
      put(x, y), c++;
    }
  printf("%s %d", row, seed);
  for (int t = 1; t <= at[nat - 1]; t++) {
    memset(add, 0, sizeof add);
    for (int i = n; i > 1;) { int j = (int)(U() * i--); Ag s = A[i]; A[i] = A[j], A[j] = s; }
    for (int i = 0; i < n; i++) {
      double v[3];
      for (int k = 0; k < 3; k++) { double h = A[i].a + (k - 1) * M_PI / 4; v[k] = smell(A[i].x + 5 * cos(h), A[i].y + 5 * sin(h)); }
      if (v[1] > v[0] && v[1] > v[2]) continue;
      if (v[1] < v[0] && v[1] < v[2]) A[i].a += U() < 0.5 ? -M_PI / 4 : M_PI / 4;
      else if (v[0] > v[2]) A[i].a -= M_PI / 4;
      else if (v[2] > v[0]) A[i].a += M_PI / 4;
    }
    static int claim[MH][MW];
    if (sync_) {
      // A cell must be empty before the step. The agents are in random order, so the last claim is a fair lot.
      memset(claim, 0, sizeof claim);
      for (int i = 0; i < n; i++) {
        int X = (int)floor(A[i].x + ss * cos(A[i].a)), Y = (int)floor(A[i].y + ss * sin(A[i].a));
        if (X >= 0 && Y >= 0 && X < W && Y < H && isOpen[Y][X] && !agentAt[Y][X]) claim[Y][X] = i + 1;
      }
    }
    for (int i = 0; i < n; i++) {
      double x = A[i].x + ss * cos(A[i].a), y = A[i].y + ss * sin(A[i].a);
      int X = (int)floor(x), Y = (int)floor(y), X0 = (int)A[i].x, Y0 = (int)A[i].y, same = X == X0 && Y == Y0;
      int ok = X >= 0 && Y >= 0 && X < W && Y < H && isOpen[Y][X] && (same || (sync_ ? claim[Y][X] == i + 1 : !agentAt[Y][X]));
      A[i].moved = ok;
      if (!ok) { A[i].a = U() * 2 * M_PI; continue; }
      agentAt[Y0][X0] = 0, agentAt[Y][X] = 1, A[i].x = x, A[i].y = y, add[Y][X] += dep;
    }
    if (sync_) for (int i = 0; i < n; i++) agentAt[(int)A[i].y][(int)A[i].x] = 1; // a cell that one left and another held
    if (t % 3 == 0) {
      int old = n, m = 0;
      static Ag born[MA];
      int nb = 0;
      for (int i = 0; i < old; i++) {
        Ag a = A[i];
        int X = (int)a.x, Y = (int)a.y;
        if (now(X, Y, 2) > 20) { agentAt[Y][X] = 0; continue; }
        A[m++] = a;
        int c = now(X, Y, 4);
        if (!a.moved || c < gmin || c > 10) continue;
        int fx[8], fy[8], k = 0;
        for (int q = 0; q < 9; q++) {
          int x = X + q % 3 - 1, y = Y + q / 3 - 1;
          if (x >= 0 && y >= 0 && x < W && y < H && isOpen[y][x] && !agentAt[y][x]) fx[k] = x, fy[k++] = y;
        }
        if (!k) continue;
        int q = (int)(U() * k);
        agentAt[fy[q]][fx[q]] = 1;
        born[nb++] = (Ag){.x = fx[q] + U(), .y = fy[q] + U(), .a = U() * 2 * M_PI};
      }
      n = m;
      for (int i = 0; i < nb; i++) A[n++] = born[i];
    }
    sums();
    for (int y = 0; y < H; y++)
      for (int x = 0; x < W; x++) {
        trail[y][x] += add[y][x];
        if (foodAt[y][x]) trail[y][x] += food * (block(x, y, cov / 2) ? phi : 1);
      }
    if (weak > 0)
      for (int q = 0; q < ns; q++)
        if (row[q] == '1') { const int *p = g == 1 ? st1[q] : st2[q]; trail[p[1]][p[0]] += weak; }
    for (int p = 0; p < passes; p++) mean();
    for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) trail[y][x] *= 1 - 1e-4;
    for (int k = 0; k < nat; k++)
      if (at[k] == t) {
        int o[3] = {0, 0, 0};
        for (int y = 0; y < H; y++) for (int x = 0; x < W; x++) if (agentAt[y][x]) o[foodAt[y][x]] = 1;
        printf(" %d:%d%d", t, o[1], o[2]);
      }
  }
  printf(" %d\n", n);
  fflush(stdout);
}
int main(int c, char **v) {
  for (int i = 1; i < c; i++) {
    char *e = strchr(v[i], '=');
    if (!e) return 2;
    *e++ = 0;
    const char *k[] = {"g", "seed0", "seeds", "win", "passes", "cov", "n0", "gmin", "sync"};
    int *t[] = {&g, &seed0, &seeds, &win, &passes, &cov, &n0, &gmin, &sync_}, hit = 0;
    for (int q = 0; q < 9; q++) if (!strcmp(v[i], k[q])) *t[q] = atoi(e), hit = 1;
    const char *kd[] = {"dep", "ss", "phi", "food", "weak"};
    double *d[] = {&dep, &ss, &phi, &food, &weak};
    for (int q = 0; q < 5; q++) if (!strcmp(v[i], kd[q])) *d[q] = atof(e), hit = 1;
    if (!strcmp(v[i], "row")) snprintf(row, sizeof row, "%s", e), hit = 1;
    if (!strcmp(v[i], "at")) for (char *p = strtok(e, ","); p; p = strtok(0, ",")) at[nat++] = atoi(p), hit = 1;
    if (!hit) return fprintf(stderr, "unknown key %s\n", v[i]), 2;
  }
  if (!nat) at[nat++] = g == 1 ? 5000 : 6000;
  if (g == 1) {
    W = 79, H = 200, rect(13, 19, 27, 148), rect(53, 39, 67, 115), rect(13, 63, 67, 77);
    round_(20, 18, 10.4, 0), round_(60, 38, 10.4, 0), round_(20, 148, 10.4, 0), round_(60, 115, 10.4, 0);
    round_(20, 148, 4.4, 1), round_(60, 115, 4.4, 2);
  } else {
    W = 138, H = 168, rect(13, 69, 119, 83), rect(42, 17, 56, 83), rect(88, 47, 102, 83), rect(51, 69, 65, 150);
    round_(13, 76, 10.4, 0), round_(49, 17, 10.4, 0), round_(95, 48, 10.4, 0), round_(119, 76, 10.4, 0), round_(58, 151, 10.4, 0);
    round_(58, 152, 4.4, 1), round_(120, 76, 4.4, 2);
  }
  for (int s = 0; s < seeds; s++) run(seed0 + s);
}
