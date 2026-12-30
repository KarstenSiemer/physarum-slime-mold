// How straight the tubes are:  cc -O3 -o bends bends.c -lm && ./bends <cells> <file without .trail> ...
// From 4,000 cells with thick trail it follows the axis of the tube to both sides (the least axis of the structure
// tensor), 30 and 60 cells of way, and gives: the mean angle between start and end after 30 and 60 cells; the share of
// starts whose tube goes on for 60 cells and turns by less than 8 degrees there ("beams"); the share of ways that hold.
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
static int N; static float *T;
static float half(uint16_t h) { int e = (h >> 10) & 31; int m = h & 1023; return e ? ldexpf(1 + m / 1024.f, e - 15) : ldexpf(m, -24); }
static int w(int a) { return ((a % N) + N) % N; }
static float at(int x, int y, int z) { return T[((size_t)w(z) * N + w(y)) * N + w(x)]; }
static float lin(const double *p) {
  int c[3]; double f[3]; float s = 0;
  for (int i = 0; i < 3; i++) { double q = p[i] - 0.5; c[i] = floor(q); f[i] = q - c[i]; }
  for (int k = 0; k < 8; k++) s += (k & 1 ? f[0] : 1 - f[0]) * (k & 2 ? f[1] : 1 - f[1]) * (k & 4 ? f[2] : 1 - f[2]) * at(c[0] + (k & 1), c[1] + (k >> 1 & 1), c[2] + (k >> 2));
  return s;
}
static void axis(const double *p, double *d) {
  double J[3][3] = {{0}}; int c[3] = {floor(p[0]), floor(p[1]), floor(p[2])};
  for (int z = -4; z <= 4; z++) for (int y = -4; y <= 4; y++) for (int x = -4; x <= 4; x++) {
    if (x * x + y * y + z * z > 18) continue;
    int a = c[0] + x, b = c[1] + y, e = c[2] + z;
    double g[3] = {at(a + 1, b, e) - at(a - 1, b, e), at(a, b + 1, e) - at(a, b - 1, e), at(a, b, e + 1) - at(a, b, e - 1)};
    for (int i = 0; i < 3; i++) for (int j = 0; j < 3; j++) J[i][j] += g[i] * g[j];
  }
  // The least axis: power steps on (trace - J).
  double tr = J[0][0] + J[1][1] + J[2][2] + 1e-9, v[3] = {d[0], d[1], d[2]};
  for (int k = 0; k < 40; k++) {
    double u[3], l = 0;
    for (int i = 0; i < 3; i++) { u[i] = tr * v[i]; for (int j = 0; j < 3; j++) u[i] -= J[i][j] * v[j]; l += u[i] * u[i]; }
    l = sqrt(l) + 1e-12; for (int i = 0; i < 3; i++) v[i] = u[i] / l;
  }
  double s = v[0] * d[0] + v[1] * d[1] + v[2] * d[2] < 0 ? -1 : 1;
  for (int i = 0; i < 3; i++) d[i] = s * v[i];
}
int main(int c, char **v) {
  N = atoi(v[1]); size_t M = (size_t)N * N * N; T = malloc(M * 4); uint16_t *h = malloc(M * 2);
  printf("%-22s turn30 turn60 beams  held\n", "file");
  for (int f = 2; f < c; f++) {
    char name[999]; snprintf(name, 999, "%s.trail", v[f]); FILE *in = fopen(name, "rb"); if (!in || fread(h, 2, M, in) != M) return 1; fclose(in);
    for (size_t i = 0; i < M; i++) T[i] = half(h[i]);
    srand(7); double t30 = 0, t60 = 0; int n30 = 0, n60 = 0, beams = 0, all = 0;
    while (all < 4000) {
      double p[3] = {rand() % N + 0.5, rand() % N + 0.5, rand() % N + 0.5}; if (lin(p) < 15) continue;
      all++;
      double d[3] = {0.61, 0.53, 0.59}; axis(p, d); double s[3] = {d[0], d[1], d[2]};
      for (int k = 1; k <= 30; k++) {
        for (int i = 0; i < 3; i++) p[i] += 2 * d[i];
        // Back to the middle of the tube: a small step up the trail.
        double g[3]; for (int i = 0; i < 3; i++) { double a[3] = {p[0], p[1], p[2]}, b[3] = {p[0], p[1], p[2]}; a[i] += 1; b[i] -= 1; g[i] = lin(a) - lin(b); }
        double along = g[0] * d[0] + g[1] * d[1] + g[2] * d[2], l = 0; for (int i = 0; i < 3; i++) { g[i] -= along * d[i]; l += g[i] * g[i]; }
        l = sqrt(l) + 2; for (int i = 0; i < 3; i++) p[i] += 0.8 * g[i] / l;
        if (lin(p) < 5) break;
        axis(p, d);
        double turn = acos(fmin(1, fmax(-1, d[0] * s[0] + d[1] * s[1] + d[2] * s[2]))) * 57.2958;
        if (k == 15) t30 += turn, n30++;
        if (k == 30) { t60 += turn, n60++; beams += turn < 8; }
      }
    }
    const char *b = strrchr(v[f], '/'); printf("%-22s %5.1f  %5.1f  %.3f  %.2f\n", b ? b + 1 : v[f], t30 / n30, t60 / n60, beams / (double)all, n60 / (double)all);
  }
}
