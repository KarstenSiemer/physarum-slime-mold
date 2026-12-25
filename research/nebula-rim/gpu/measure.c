// Measures of dumps of the GPU:  measure <cells> <file without .trail> ...   One line for each. A later file of the same
// call is also compared with the one before ("same": share of the filled cells that both have).
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <stdint.h>
#include <omp.h>
typedef struct { float x, y, z, dx, dy, dz; } Agent;
static struct { int N; long agents; uint64_t seed; } P;
static float *T; static Agent *A;
static inline uint64_t mix(uint64_t z) { z += 0x9e3779b97f4a7c15ull; z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9ull; z = (z ^ (z >> 27)) * 0x94d049bb133111ebull; return z ^ (z >> 31); }
static inline float rnd(uint64_t *s) { *s += 0x9e3779b97f4a7c15ull; return (float)(mix(*s) >> 40) * (1.f / 16777216.f); }
static inline long cell(double x, double y, double z) { int N = P.N; return ((((long)floor(z) + N) % N) * N + ((long)floor(y) + N) % N) * N + ((long)floor(x) + N) % N; }
#include "../prototype/measure.h.c"
static void *slurp(const char *f, const char *end, long *size) { char n[600]; snprintf(n, 600, "%s%s", f, end); FILE *i = fopen(n, "rb"); if (!i) { perror(n); exit(1); }
  fseek(i, 0, SEEK_END); *size = ftell(i); rewind(i); void *b = malloc(*size); fread(b, 1, *size, i); fclose(i); return b; }
int main(int c, char **v) { P.N = atoi(v[1]); P.seed = 1; omp_set_num_threads(4); long n3 = (long)P.N * P.N * P.N, z; T = malloc(n3 * 4); uint8_t *old = 0;
  printf("%-22s %6s %6s | %5s %5s %5s | %4s %4s %4s | %5s %5s | %5s %5s %5s | %5s %5s\n", "file", "fill%", "tmax", "line", "sheet", "blob", "r10", "r50", "r90", "gap50", "gap95", "loops", "parts", "big", "same", "axis");
  for (int k = 2; k < c; k++) { __fp16 *h = slurp(v[k], ".trail", &z); for (long i = 0; i < n3; i++) T[i] = h[i]; free(h);
    uint32_t *a = slurp(v[k], ".agents", &z); P.agents = z / 16; A = malloc(P.agents * sizeof(Agent)); double ax = 0;
    for (long i = 0; i < P.agents; i++) { float *f = (float *)(a + 4 * i); uint32_t w = a[4 * i + 3]; float x = ((int)(w & 8191) - 4095) / 4095.f, y = ((int)(w >> 13 & 8191) - 4095) / 4095.f, q = 1 - fabsf(x) - fabsf(y), t = fmaxf(-q, 0);
      x += x >= 0 ? -t : t; y += y >= 0 ? -t : t; float l = 1 / sqrtf(x * x + y * y + q * q); x *= l; y *= l; q *= l; A[i] = (Agent){ f[0], f[1], f[2], x, y, q }; ax += pow(x, 4) + pow(y, 4) + pow(q, 4); }
    Meas m = measure(3); float *G = smoothed(T, P.N, 1); uint8_t *o = mask_of(G, P.N, 3); double both = 0, any = 0; if (old) for (long i = 0; i < n3; i++) { both += o[i] & old[i]; any += o[i] | old[i]; } free(old); old = o; free(G);
    const char *b = strrchr(v[k], '/'); printf("%-22s %6.2f %6.0f | %5.2f %5.2f %5.2f | %4.1f %4.1f %4.1f | %5.1f %5.1f | %5ld %5ld %5.2f | %5.2f %5.2f\n", b ? b + 1 : v[k], 100 * m.fill, m.tmax, m.lin, m.plan, m.sph, m.r10, m.r50, m.r90, m.hole50, m.hole95, m.loops, m.comps, m.big, any ? both / any : 0, ax / (.6 * P.agents)); fflush(stdout);
    free(a); free(A); }
  return 0; }
