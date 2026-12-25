// run key=value ...: runs the rules, prints the measures and writes small pictures. Build: see build.sh
#include "sim.h.c"
#include "measure.h.c"
#include "render.h.c"
#include <fcntl.h>
#include <unistd.h>
// A new file that only its owner may read and write.
static FILE *create(const char *name) { int d = open(name, O_WRONLY | O_CREAT | O_TRUNC, 0600); FILE *o = d < 0 ? 0 : fdopen(d, "wb"); if (!o) { perror(name); exit(1); } return o; }
int main(int c, char **v) { int steps = 600, every = 200, w = 480, h = 480, pic = 1, first = 0, dump = 0; float limit = 0, dist = 1.5f, inside = 0; const char *out = "t";
  for (int i = 1; i < c; i++) { if (sscanf(v[i], "steps=%d", &steps) || sscanf(v[i], "every=%d", &every) || sscanf(v[i], "w=%d", &w) || sscanf(v[i], "h=%d", &h) || sscanf(v[i], "pic=%d", &pic) || sscanf(v[i], "limit=%f", &limit) || sscanf(v[i], "dist=%f", &dist) || sscanf(v[i], "inside=%f", &inside) || sscanf(v[i], "first=%d", &first) || sscanf(v[i], "dump=%d", &dump)) continue;
    if (!strncmp(v[i], "out=", 4)) { out = v[i] + 4; continue; } if (!set_par(v[i]) && !set_light(v[i])) { fprintf(stderr, "unknown %s\n", v[i]); return 1; } }
  if (limit == 0) limit = .1f * P.TT; L.bound = !inside; if (L.far == 200) L.far = inside ? P.N * 1.2f : P.N * 3.f; if (L.warm == 30) L.warm = P.TT;
  init_sim(); long n3 = (long)P.N * P.N * P.N; uint8_t *old = 0; float *img = malloc(3L * w * h * 4); double t0 = omp_get_wtime(), ts = 0;
  printf("%-14s %5s %6s %6s %5s %5s %5s %5s | %4s %4s %4s | %5s %5s | %5s %5s %4s %5s | %5s %5s %5s ms\n", "out", "step", "fill", "tmax", "line", "sheet", "blob", "nmax", "r10", "r50", "r90", "gap50", "gap95", "loops", "parts", "cav", "big", "same", "corr", "axis");
  float *Told = 0;
  for (int s = 1; s <= steps; s++) { double a = omp_get_wtime(); step_sim(); ts += omp_get_wtime() - a;
    if (s % every && s != steps && s != first) continue; Meas m = measure(limit); uint32_t cm = 0; for (long i = 0; i < n3; i++) if (C[i] > cm) cm = C[i];
    float *G = smoothed(T, P.N, 1); uint8_t *k = mask_of(G, P.N, limit); double both = 0, any = 0, sx = 0, sy = 0, xx = 0, yy = 0, xy = 0;
    if (old) for (long i = 0; i < n3; i++) { both += k[i] & old[i]; any += k[i] | old[i]; double p = G[i], q = Told[i]; sx += p; sy += q; xx += p * p; yy += q * q; xy += p * q; }
    double co = old ? (xy - sx * sy / n3) / sqrt((xx - sx * sx / n3) * (yy - sy * sy / n3)) : 0;
    double ax = 0; for (long i = 0; i < P.agents; i++) { double x = A[i].dx, y = A[i].dy, z = A[i].dz, p = x * x, q = y * y, r = z * z; ax += p * p + q * q + r * r; } ax /= .6 * P.agents; // 1: no axis of the grid is preferred
    printf("%-14s %5d %6.4f %6.0f %5.2f %5.2f %5.2f %5u | %4.1f %4.1f %4.1f | %5.1f %5.1f | %5ld %5ld %4ld %5.2f | %5.2f %5.2f %5.2f %3.0f\n", out, s, m.fill, m.tmax, m.lin, m.plan, m.sph, cm, m.r10, m.r50, m.r90, m.hole50, m.hole95, m.loops, m.comps, m.cav, m.big, any ? both / any : 0, co, ax, 1000 * ts / s); fflush(stdout);
    free(old); old = k; free(Told); Told = G;
    if (dump) { char f[300]; snprintf(f, 300, "%s-%05d.bin", out, s); FILE *o = create(f); fwrite(T, 4, n3, o); fwrite(S, 4, n3, o); fclose(o); }
    if (pic) { light_fields(); float n = P.N, eye[3] = { n * (.5f + dist * .62f), n * (.5f - dist * .72f), n * (.5f + dist * .32f) }, at[3] = { n / 2, n / 2, n / 2 };
      if (inside > 1) { L.ball = .5f; float a = inside; eye[0] = n * (.5f + a * .62f); eye[1] = n * (.5f - a * .72f); eye[2] = n * (.5f + a * .32f); } else if (inside) { eye[0] = n * .1f; eye[1] = n * .1f; eye[2] = n * .3f; at[0] = n * .9f; at[1] = n * .8f; at[2] = n * .55f; }
      Cam cm2 = look(eye, at, inside == 1 ? 65 : 42, h); picture(img, w, h, cm2, 0); bloom(img, w, h, .25f); char f[300]; snprintf(f, 300, "%s-%05d.png", out, s); save(f, img, w, h); } }
  fprintf(stderr, "%s %.0f s\n", out, omp_get_wtime() - t0); return 0; }
