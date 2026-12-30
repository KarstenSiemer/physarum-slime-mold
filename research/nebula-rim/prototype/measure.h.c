// The measures of a net in a volume that repeats, for any size of the volume.
// Measures of the shape of the trail. Included by run.c after sim.h.c.
typedef struct { double fill, lin, plan, sph, comp, r10, r50, r90, hole50, hole95, big; long loops, comps, cav; double ncore, tmax, linThick; } Meas;
static float *smoothed(const float *G, int N, int times) { // binomial blur 1 2 1, wrapped
  long n2 = (long)N * N, n3 = n2 * N; float *a = malloc(n3 * 4), *b = malloc(n3 * 4); memcpy(a, G, n3 * 4); int m = N - 1;
  for (int t = 0; t < times; t++) for (int ax = 0; ax < 3; ax++) {
#pragma omp parallel for
    for (int z = 0; z < N; z++) for (int y = 0; y < N; y++) for (int x = 0; x < N; x++) {
      long i = ((long)z * N + y) * N + x, u, d;
      if (ax == 0) { u = i - x + ((x + 1) + N) % N; d = i - x + ((x - 1) + N) % N; }
      else if (ax == 1) { u = i + ((long)((y + 1) + N) % N - y) * N; d = i + ((long)((y - 1) + N) % N - y) * N; }
      else { u = i + ((long)((z + 1) + N) % N - z) * n2; d = i + ((long)((z - 1) + N) % N - z) * n2; }
      b[i] = .5f * a[i] + .25f * (a[u] + a[d]); }
    float *t2 = a; a = b; b = t2; }
  free(b); return a;
}
static void edt1(float *f, int n, float *d, int *v, float *z) { // squared distance, Felzenszwalb and Huttenlocher's lower envelope
  int k = 0; v[0] = 0; z[0] = -1e20f; z[1] = 1e20f;
  for (int q = 1; q < n; q++) { float s;
    for (;;) { s = ((f[q] + (float)q * q) - (f[v[k]] + (float)v[k] * v[k])) / (2.f * q - 2.f * v[k]); if (s <= z[k] && k > 0) k--; else break; }
    if (s <= z[k]) { v[0] = q; z[0] = -1e20f; z[1] = 1e20f; k = 0; } else { k++; v[k] = q; z[k] = s; z[k + 1] = 1e20f; } }
  k = 0; for (int q = 0; q < n; q++) { while (z[k + 1] < q) k++; d[q] = ((float)q - v[k]) * ((float)q - v[k]) + f[v[k]]; } }
static float *edt(const uint8_t *m, int want, int N) { // distance of the cells with m == want to the nearest other cell
  long n2 = (long)N * N, n3 = n2 * N; float *g = malloc(n3 * 4); for (long i = 0; i < n3; i++) g[i] = m[i] == want ? 1e6f : 0;
  long st[3] = { 1, N, n2 };
  for (int ax = 0; ax < 3; ax++) {
#pragma omp parallel
    { float *f = malloc(3 * N * 4), *d = malloc(3 * N * 4), *z = malloc((3 * N + 1) * 4); int *v = malloc(3 * N * 4);
#pragma omp for
      for (long l = 0; l < n2; l++) { long a = l / N, b = l % N, o = ax == 0 ? l * N : ax == 1 ? a * n2 + b : l;
        for (int q = 0; q < 3 * N; q++) f[q] = g[o + (q % N) * st[ax]];
        edt1(f, 3 * N, d, v, z); for (int q = 0; q < N; q++) g[o + q * st[ax]] = d[q + N]; }
      free(f); free(d); free(z); free(v); } }
  for (long i = 0; i < n3; i++) g[i] = sqrtf(g[i]);
  return g; }
static int cmpf(const void *a, const void *b) { float x = *(float *)a, y = *(float *)b; return x < y ? -1 : x > y; }
static long label(const uint8_t *m, int want, int N, int conn26, long *big) { // connected parts, wrapped
  long n2 = (long)N * N, n3 = n2 * N, parts = 0; uint8_t *seen = calloc(n3, 1); uint32_t *st = malloc(n3 * 4); *big = 0; int M = N - 1;
  for (long i = 0; i < n3; i++) if (m[i] == want && !seen[i]) { long sp = 0, sz = 0; st[sp++] = i; seen[i] = 1; parts++;
    while (sp) { long c = st[--sp]; sz++; int x = c % N, y = (c / N) % N, z = c / n2;
      for (int dz = -1; dz < 2; dz++) for (int dy = -1; dy < 2; dy++) for (int dx = -1; dx < 2; dx++) {
        int s = abs(dx) + abs(dy) + abs(dz); if (!s || (!conn26 && s > 1)) continue;
        long j = ((long)((z + dz) + N) % N * N + ((y + dy) + N) % N) * N + ((x + dx) + N) % N; if (m[j] == want && !seen[j]) { seen[j] = 1; st[sp++] = j; } } }
    if (sz > *big) *big = sz; }
  free(seen); free(st); return parts; }
static void eig3(double a[6], double *e) { // xx yy zz xy xz yz, from the largest
  double q = (a[0] + a[1] + a[2]) / 3, p1 = a[3] * a[3] + a[4] * a[4] + a[5] * a[5];
  double p2 = (a[0] - q) * (a[0] - q) + (a[1] - q) * (a[1] - q) + (a[2] - q) * (a[2] - q) + 2 * p1, p = sqrt(p2 / 6) + 1e-30;
  double b0 = (a[0] - q) / p, b1 = (a[1] - q) / p, b2 = (a[2] - q) / p, b3 = a[3] / p, b4 = a[4] / p, b5 = a[5] / p;
  double r = (b0 * (b1 * b2 - b5 * b5) - b3 * (b3 * b2 - b5 * b4) + b4 * (b3 * b5 - b1 * b4)) / 2; r = r < -1 ? -1 : r > 1 ? 1 : r;
  double f = acos(r) / 3; e[0] = q + 2 * p * cos(f); e[2] = q + 2 * p * cos(f + 2.0943951); e[1] = 3 * q - e[0] - e[2]; }

// limit: a cell belongs to the net when its trail (blurred a little) passes limit.
static uint8_t *mask_of(const float *G, int N, float limit) { long n3 = (long)N * N * N; uint8_t *m = malloc(n3); for (long i = 0; i < n3; i++) m[i] = G[i] > limit; return m; }
static Meas measure(float limit) {
  Meas r = { 0 }; int N = P.N, M = N - 1; long n2 = (long)N * N, n3 = n2 * N; float *G = smoothed(T, N, 1); uint8_t *m = mask_of(G, N, limit);
  long f = 0; double tm = 0; for (long i = 0; i < n3; i++) { f += m[i]; if (T[i] > tm) tm = T[i]; } r.fill = (double)f / n3; r.tmax = tm;
  if (f < 50) { free(G); free(m); return r; }
  float *D = edt(m, 1, N), *H = edt(m, 0, N); // radius inside, distance to the net outside
  // Thickness: local maxima of the inside distance.
  float *v = malloc(n3 * 4); long nv = 0;
  for (long i = 0; i < n3; i++) if (m[i]) { int x = i % N, y = (i / N) % N, z = i / n2, ok = 1; float d = D[i];
    for (int k = 0; k < 27 && ok; k++) { long j = ((long)((z + k / 9 - 1) + N) % N * N + ((y + k / 3 % 3 - 1) + N) % N) * N + ((x + k % 3 - 1) + N) % N; if (D[j] > d) ok = 0; }
    if (ok) v[nv++] = d; }
  qsort(v, nv, 4, cmpf); r.r10 = v[nv / 10]; r.r50 = v[nv / 2]; r.r90 = v[(long)(nv * .9)];
  nv = 0; for (long i = 0; i < n3; i += 7) if (!m[i]) v[nv++] = H[i]; if (nv) { qsort(v, nv, 4, cmpf); r.hole50 = v[nv / 2]; r.hole95 = v[(long)(nv * .95)]; } free(v);
  long b; r.comps = label(m, 1, N, 1, &b); r.big = (double)b / f; long hb; r.cav = label(m, 0, N, 0, &hb) - 1; // cavities: parts of the outside but one
  // Euler number of the union of closed cubes (so 26-connected): V - E + F - C.
  long V = 0, E = 0, F = 0;
#pragma omp parallel for reduction(+ : V, E, F)
  for (int z = 0; z < N; z++) for (int y = 0; y < N; y++) for (int x = 0; x < N; x++) {
#define O(a, b, c) m[((long)((z - (c)) + N) % N * N + ((y - (b)) + N) % N) * N + ((x - (a)) + N) % N]
    int o = O(0,0,0), a = O(1,0,0), b2 = O(0,1,0), c = O(0,0,1), d = O(1,1,0), e = O(1,0,1), g = O(0,1,1), h = O(1,1,1);
    V += o | a | b2 | c | d | e | g | h; E += (o | b2 | c | g) + (o | a | c | e) + (o | a | b2 | d); F += (o | a) + (o | b2) + (o | c); }
  long chi = V - E + F - f; r.loops = r.comps + r.cav - chi;
  // Shape: the inertia of the mass in a ball of 9 cells round the centre of the strand that a random agent is on.
  uint64_t s = mix(P.seed + 99); int R = 9; double sl = 0, sp = 0, ss = 0, slt = 0; long nt = 0, ns = 0;
#pragma omp parallel for reduction(+ : sl, sp, ss, slt, nt, ns)
  for (int k = 0; k < 3000; k++) { uint64_t t = mix(s + k); Agent a = A[(long)(rnd(&t) * P.agents)]; double cx = a.x, cy = a.y, cz = a.z, I[6], w;
    if (!m[cell(cx, cy, cz)]) continue;
    for (int it = 0; it < 4; it++) { int q = it < 3 ? 5 : R; double X = 0, Y = 0, Z = 0; w = 0; memset(I, 0, sizeof I);
      int cellX = floor(cx), cellY = floor(cy), cellZ = floor(cz);
      for (int dz = -q; dz <= q; dz++) for (int dy = -q; dy <= q; dy++) for (int dx = -q; dx <= q; dx++) { if (dx * dx + dy * dy + dz * dz > q * q) continue;
        double g = G[((long)((cellZ + dz) + N) % N * N + ((cellY + dy) + N) % N) * N + ((cellX + dx) + N) % N]; if (g < limit) continue;
        w += g; X += g * dx; Y += g * dy; Z += g * dz; I[0] += g * dx * dx; I[1] += g * dy * dy; I[2] += g * dz * dz; I[3] += g * dx * dy; I[4] += g * dx * dz; I[5] += g * dy * dz; }
      if (w <= 0) break; X /= w; Y /= w; Z /= w;
      if (it < 3) { cx = cellX + .5 + X; cy = cellY + .5 + Y; cz = cellZ + .5 + Z; }
      else { I[0] = I[0] / w - X * X; I[1] = I[1] / w - Y * Y; I[2] = I[2] / w - Z * Z; I[3] = I[3] / w - X * Y; I[4] = I[4] / w - X * Z; I[5] = I[5] / w - Y * Z; } }
    if (w <= 0) continue; double e[3]; eig3(I, e); if (e[0] <= 0) continue; ns++; sl += (e[0] - e[1]) / e[0]; sp += (e[1] - e[2]) / e[0]; ss += e[2] / e[0]; (void)slt; (void)nt; }
  if (ns) { r.lin = sl / ns; r.plan = sp / ns; r.sph = ss / ns; }
  free(D); free(H); free(G); free(m); return r; }
