// A picture of the trail as light in a volume. Included by run.c. Own code.
typedef struct { float eye[3], fwd[3], right[3], up[3], focal; } Cam;
static struct { float gain, dens, lo, warm, far, near, step, shade, fog, soft, bound, gas, open, ball, ema, dark; int smooth; } L = {
  .gain = 1, .dens = .03f, .lo = .6f, .warm = 30, .far = 200, .near = 4, .step = .7f, .shade = .7f, .fog = 2.2f, .soft = 1, .bound = 0,   .gas = 1, .open = 14, .ball = 0, .ema = 1, .dark = .09f, .smooth = 0 };
static float *G1, *G2, *Gs; static uint8_t *Occ; // trail, wide trail (4 cells), slow trail, occupied blocks of 4 cells
static inline float tri(const float *g, int N, float x, float y, float z) { int m = N - 1; x -= .5f; y -= .5f; z -= .5f;
  float fx = floorf(x), fy = floorf(y), fz = floorf(z); int a = (int)fx & m, b = (int)fy & m, c = (int)fz & m, a1 = (a + 1) & m, b1 = (b + 1) & m, c1 = (c + 1) & m;
  x -= fx; y -= fy; z -= fz; const float *p = g + ((long)c * N) * N, *q = g + ((long)c1 * N) * N; long r = (long)b * N, r1 = (long)b1 * N;
  float u = (p[r + a] * (1 - x) + p[r + a1] * x) * (1 - y) + (p[r1 + a] * (1 - x) + p[r1 + a1] * x) * y;
  float v = (q[r + a] * (1 - x) + q[r + a1] * x) * (1 - y) + (q[r1 + a] * (1 - x) + q[r1 + a1] * x) * y; return u * (1 - z) + v * z; }
static inline float bsp(const float *g, int N, float x, float y, float z) { int m = N - 1; float w[3][3]; int o[3]; float p[3] = { x, y, z };
  for (int k = 0; k < 3; k++) { float f = floorf(p[k]), t = p[k] - f; o[k] = (int)f; w[k][0] = .5f * (1 - t) * (1 - t); w[k][2] = .5f * t * t; w[k][1] = 1 - w[k][0] - w[k][2]; }
  float s = 0; int X[3] = { (o[0] - 1) & m, o[0] & m, (o[0] + 1) & m };
  for (int c = 0; c < 3; c++) for (int b = 0; b < 3; b++) { const float *r = g + ((long)((o[2] + c - 1) & m) * N + ((o[1] + b - 1) & m)) * N;
    s += w[2][c] * w[1][b] * (w[0][0] * r[X[0]] + w[0][1] * r[X[1]] + w[0][2] * r[X[2]]); } return s; }
static inline float ss(float a, float b, float x) { x = (x - a) / (b - a); x = x < 0 ? 0 : x > 1 ? 1 : x; return x * x * (3 - 2 * x); }
static void light_fields(void) { int N = P.N; free(G2); free(Gs); float *g1 = smoothed(T, N, L.smooth);
  if (!G1 || L.ema >= 1) { free(G1); G1 = g1; } else { long n3 = (long)N * N * N; // a short memory from picture to picture
#pragma omp parallel for
    for (long i = 0; i < n3; i++) G1[i] += L.ema * (g1[i] - G1[i]); free(g1); }
  Gs = smoothed(S, N, 1);
  int q = N / 4; long q3 = (long)q * q * q; float *g = calloc(q3, 4); Occ = realloc(Occ, q3); uint8_t *o = calloc(q3, 1);
#pragma omp parallel for
  for (int z = 0; z < q; z++) for (int y = 0; y < q; y++) for (int x = 0; x < q; x++) { float s = 0, mx = 0;
    for (int k = 0; k < 64; k++) { float v = G1[((long)(4 * z + k / 16) * N + 4 * y + k / 4 % 4) * N + 4 * x + k % 4]; s += v; if (v > mx) mx = v; }
    g[((long)z * q + y) * q + x] = s / 64; o[((long)z * q + y) * q + x] = mx > L.lo * .5f; }
  int m = q - 1;
  for (int z = 0; z < q; z++) for (int y = 0; y < q; y++) for (int x = 0; x < q; x++) { int a = 0; for (int k = 0; k < 27; k++)
    a |= o[((long)((z + k / 9 - 1) & m) * q + ((y + k / 3 % 3 - 1) & m)) * q + ((x + k % 3 - 1) & m)]; Occ[((long)z * q + y) * q + x] = a; }
  G2 = smoothed(g, q, 3); free(g); free(o); }
static Cam look(const float *eye, const float *at, float fov, int h) { Cam c; float l = 0; for (int k = 0; k < 3; k++) { c.eye[k] = eye[k]; c.fwd[k] = at[k] - eye[k]; l += c.fwd[k] * c.fwd[k]; }
  l = 1 / sqrtf(l); for (int k = 0; k < 3; k++) c.fwd[k] *= l; float *f = c.fwd; float r[3] = { f[1], -f[0], 0 }; l = 1 / (sqrtf(r[0] * r[0] + r[1] * r[1]) + 1e-9f);
  for (int k = 0; k < 3; k++) c.right[k] = r[k] * l; float *a = c.right; c.up[0] = a[1] * f[2] - a[2] * f[1]; c.up[1] = a[2] * f[0] - a[0] * f[2]; c.up[2] = a[0] * f[1] - a[1] * f[0];
  c.focal = h * .5f / tanf(fov * M_PI / 360); return c; }
static void hue(float heat, float young, float *c) { // deep blue, cyan, violet, rose, orange, cream; young parts are teal
  static const float R[6][3] = { { .015f, .06f, .42f }, { .02f, .28f, .66f }, { .20f, .12f, .72f }, { .74f, .09f, .46f }, { 1.f, .30f, .17f }, { 1.f, .70f, .38f } };
  float h = heat * 5; h = h < 0 ? 0 : h > 4.999f ? 4.999f : h; int i = (int)h; h -= i; for (int k = 0; k < 3; k++) c[k] = R[i][k] * (1 - h) + R[i + 1][k] * h;
  static const float Y[3] = { .02f, .62f, .50f }; for (int k = 0; k < 3; k++) c[k] += (Y[k] - c[k]) * young; }
static void picture(float *img, int w, int h, Cam c, int frame) {
  int N = P.N, q = N / 4, mq = q - 1; float n = N, mean = 0; for (long i = 0; i < (long)q * q * q; i++) mean += G2[i]; mean /= (float)q * q * q; if (L.bound) mean = 1;
  float lv[3]; for (int k = 0; k < 3; k++) lv[k] = -.45f * c.right[k] + .75f * c.up[k] - .45f * c.fwd[k];
#pragma omp parallel for schedule(dynamic, 4)
  for (int j = 0; j < h; j++) for (int i = 0; i < w; i++) { float X = (i + .5f - w * .5f) / c.focal, Y = -(j + .5f - h * .5f) / c.focal, r[3], l = 0;
    for (int k = 0; k < 3; k++) { r[k] = c.fwd[k] + X * c.right[k] + Y * c.up[k]; l += r[k] * r[k]; } l = 1 / sqrtf(l); for (int k = 0; k < 3; k++) r[k] *= l;
    float t = L.near, end = L.far, col[3] = { 0, 0, 0 }, clear = 1;
    if (L.bound) for (int k = 0; k < 3; k++) { float a = (0 - c.eye[k]) / r[k], b = (n - c.eye[k]) / r[k]; if (a > b) { float u = a; a = b; b = u; } if (a > t) t = a; if (b < end) end = b; }
    float sh = 52.9829189f * fmodf((i + 5.588238f * (frame % 64)) * .06711056f + (j + 5.588238f * (frame % 64)) * .00583715f, 1.f); sh -= floorf(sh);
    float t0 = t, tg = t + 5 * sh; t += sh * L.step;
    while (t < end && clear > .01f) { float x = c.eye[0] + t * r[0], y = c.eye[1] + t * r[1], z = c.eye[2] + t * r[2];
      float fade = expf(-L.fog * (t - t0) / (L.bound ? n : L.far)); if (!L.bound) fade *= ss(L.near, L.near + L.open, t) * (1 - ss(.6f * L.far, L.far, t));
      if (L.ball > 0) { float bx = x - n / 2, by = y - n / 2, bz = z - n / 2, R = sqrtf(bx * bx + by * by + bz * bz) / n; // no edge of the box in sight: a soft ball
        if (R > L.ball && bx * r[0] + by * r[1] + bz * r[2] > 0) break; if (R > L.ball) { t += fmaxf(1.f, (R - L.ball) * n * .9f); if (tg < t) tg = t; continue; } fade *= 1 - ss(.72f * L.ball, L.ball, R); }
      if (t >= tg) { float g = tri(G2, q, x * .25f, y * .25f, z * .25f) / mean, o = L.gas * .0035f * 5 * (g * g / (1 + .3f * g)) * fade; tg += 5; // the gas: the wide density, no lines
        float C3[3]; hue(.10f + .42f * ss(.5f, 5, g), 0, C3); for (int k = 0; k < 3; k++) col[k] += clear * o * C3[k]; clear *= 1 - .4f * o; }
      int bx = ((int)floorf(x) >> 2) & mq, by = ((int)floorf(y) >> 2) & mq, bz = ((int)floorf(z) >> 2) & mq;
      if (!Occ[((long)bz * q + by) * q + bx]) { t += 3; continue; } // the blocks are widened by one, so 3 cells are safe
      float dt = L.step * (1 + t * .004f), d = L.soft ? bsp(G1, N, x, y, z) : tri(G1, N, x, y, z);
      if (d > L.lo) { float body = d * ss(L.lo, 3 * L.lo, d), wide = tri(G2, q, x * .25f, y * .25f, z * .25f), old = tri(Gs, N, x, y, z);
        float heat = .60f * powf(fminf(d / (L.warm), 1.2f), .75f) + .40f * wide / (wide + .45f * L.warm), young = .62f * ss(1.8f, 6.f, d / (old + .4f)) * (1 - .5f * heat);
        float e = 1.2f, gx = tri(G1, N, x + e, y, z) - tri(G1, N, x - e, y, z), gy = tri(G1, N, x, y + e, z) - tri(G1, N, x, y - e, z), gz = tri(G1, N, x, y, z + e) - tri(G1, N, x, y, z - e);
        float gl = sqrtf(gx * gx + gy * gy + gz * gz) + .25f * d + 1e-6f, lit = -(gx * lv[0] + gy * lv[1] + gz * lv[2]) / gl;
        // Light and shade: by the slope of the trail, and by what lies towards the light (6 and 14 cells away).
        lit = 1 + L.shade * (lit > 0 ? 1.1f * lit : .85f * lit);
        float s1 = tri(G2, q, (x + 6 * lv[0]) * .25f, (y + 6 * lv[1]) * .25f, (z + 6 * lv[2]) * .25f), s2 = tri(G2, q, (x + 14 * lv[0]) * .25f, (y + 14 * lv[1]) * .25f, (z + 14 * lv[2]) * .25f);
        lit *= .16f + 1.15f * expf(-L.dark * (s1 + .8f * s2));
        float take = (1 - expf(-L.dens * body * dt)) * fade, C3[3]; hue(heat, young, C3); float em = L.gain * clear * take * lit * (.22f + 1.75f * d / (d + .5f * L.warm));
        for (int k = 0; k < 3; k++) col[k] += em * C3[k]; clear *= 1 - take; }
      t += dt; }
    float *o = img + 3 * ((long)j * w + i); o[0] = col[0]; o[1] = col[1]; o[2] = col[2]; }
}
static void bloom(float *img, int w, int h, float amount) { // three wide soft copies
  int f = 4, W = w / f, H = h / f; if (W < 8) return; float *a = malloc(3L * W * H * 4), *b = malloc(3L * W * H * 4), *sum = calloc(3L * W * H, 4);
  for (int j = 0; j < H; j++) for (int i = 0; i < W; i++) for (int k = 0; k < 3; k++) { float s = 0; for (int v = 0; v < f; v++) for (int u = 0; u < f; u++) s += img[3 * ((long)(j * f + v) * w + i * f + u) + k]; a[3 * (j * W + i) + k] = s / (f * f); }
  int rad[3] = { 1 + h / 600, 1 + h / 200, 1 + h / 70 }; float wt[3] = { .5f, .3f, .2f };
  for (int l = 0; l < 3; l++) { for (int it = 0; it < 3; it++) { int R = rad[l];
#pragma omp parallel for
      for (int j = 0; j < H; j++) for (int k = 0; k < 3; k++) { float s = 0; for (int i = -R; i <= R; i++) s += a[3 * (j * W + (i < 0 ? 0 : i >= W ? W - 1 : i)) + k];
        for (int i = 0; i < W; i++) { b[3 * (j * W + i) + k] = s / (2 * R + 1); int p = i + R + 1, q = i - R; s += a[3 * (j * W + (p >= W ? W - 1 : p)) + k] - a[3 * (j * W + (q < 0 ? 0 : q)) + k]; } }
#pragma omp parallel for
      for (int i = 0; i < W; i++) for (int k = 0; k < 3; k++) { float s = 0; for (int j = -R; j <= R; j++) s += b[3 * ((j < 0 ? 0 : j >= H ? H - 1 : j) * W + i) + k];
        for (int j = 0; j < H; j++) { a[3 * (j * W + i) + k] = s / (2 * R + 1); int p = j + R + 1, q = j - R; s += b[3 * ((p >= H ? H - 1 : p) * W + i) + k] - b[3 * ((q < 0 ? 0 : q) * W + i) + k]; } } }
    for (long i = 0; i < 3L * W * H; i++) sum[i] += wt[l] * a[i]; }
#pragma omp parallel for
  for (int j = 0; j < h; j++) for (int i = 0; i < w; i++) { float x = (i + .5f) / f - .5f, y = (j + .5f) / f - .5f; int x0 = x < 0 ? 0 : (int)x, y0 = y < 0 ? 0 : (int)y; if (x0 > W - 2) x0 = W - 2; if (y0 > H - 2) y0 = H - 2; x -= x0; y -= y0; x = x < 0 ? 0 : x > 1 ? 1 : x; y = y < 0 ? 0 : y > 1 ? 1 : y;
    for (int k = 0; k < 3; k++) { float *s = sum + 3 * (y0 * W + x0) + k; img[3 * ((long)j * w + i) + k] += amount * ((s[0] * (1 - x) + s[3] * x) * (1 - y) + (s[3 * W] * (1 - x) + s[3 * W + 3] * x) * y); } }
  free(a); free(b); free(sum); }
static void screen(const float *img, uint8_t *o, int w, int h) { static const float bg[3] = { .0012f, .0018f, .0060f };
  for (long i = 0; i < (long)w * h; i++) { uint64_t s = mix(i); float mx = 1e-6f; for (int k = 0; k < 3; k++) if (img[3 * i + k] > mx) mx = img[3 * i + k];
    float sc = (1 - expf(-1.25f * mx)) / mx; for (int k = 0; k < 3; k++) { float v = img[3 * i + k] + bg[k]; v = .75f * v * sc + .25f * (1 - expf(-v * 1.25f)); v = powf(v < 0 ? 0 : v > 1 ? 1 : v, 1 / 2.2f) * 255 + rnd(&s); o[3 * i + k] = v > 255 ? 255 : v; } } }
static void save(const char *name, float *img, int w, int h) { uint8_t *o = malloc(3L * w * h); screen(img, o, w, h); FILE *f; char cmd[600];
  snprintf(cmd, sizeof cmd, "ffmpeg -v error -y -f rawvideo -pix_fmt rgb24 -s %dx%d -i - -frames:v 1 '%s'", w, h, name); f = popen(cmd, "w"); fwrite(o, 3, (long)w * h, f); pclose(f); free(o); }
static int set_light(const char *kv) { const char *e = strchr(kv, '='); if (!e) return 0; int n = e - kv; double v = atof(e + 1);
#define J(k) if (!strncmp(kv, "L." #k, n) && strlen(#k) + 2 == (size_t)n) { L.k = v; return 1; }
  J(gain) J(dens) J(lo) J(warm) J(far) J(near) J(step) J(shade) J(fog) J(soft) J(bound) J(gas) J(smooth) J(open) J(ball) J(ema) J(dark) return 0; }
