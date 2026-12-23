// Measures a dump of room.c: the heads, the tubes, the net and the profile from the rim inward (ADR 0115).
//
//   clang -O2 -o research/worlds/out/measure research/worlds/measure.c -lm      (run.sh builds it)
//   research/worlds/out/measure <dump.bin> body=10 open=5
//
//   body   the trail from which a cell counts as a thick part. The tables use a third of Thick trail.
//   open   a thick part counts as wide where a disc of this radius fits into it (an opening of the mask).
//
// It prints one line of JSON. All lengths are in cells.
//
//   inside  the cells of the colony: trail above 0.5, gaps of up to 30 cells closed, holes filled
//   rim     the length of its rim, about: its cells at most 1 cell from the outside
//   heads   the parts of at least 60 cells that are wide and lie at most 25 cells behind the rim. It also counts the
//           bumps of a blob, so read it with the picture.
//   head, tube, net, fringe: the cells of each kind, their share of the colony, their mean agents (`mean`), the
//           median of the agents and the mean trail. head: wide, at most 40 cells behind the rim. tube: wide, more
//           than 70 cells behind it. net: thick, but no disc of radius 3 fits. fringe: trail above 0.5, not wide, at
//           most 40 cells behind the rim.
//   near    the part of the tubes that is at most 120 cells behind the rim. It leaves out the pile in the middle.
//   agents, plasm, thick: in rings of 5 cells from the rim inward, the agents per cell of ground (holes count), the
//           share of the ground with trail above 0.5, and the share with trail above `body`
//   band    the outer 38 cells of a circle with the median radius of the trail: the agents per cell that holds one, and
//           per cell of ground
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef uint8_t Mask;
static int W, H; // the box of the dump with a margin of PAD cells
static size_t cells;
enum { PAD = 24, CLOSE = 15, RINGS = 90, RING = 5, BAND = 38 };

static void *zeros(size_t n, size_t size) {
  void *p = calloc(n, size);
  if (!p) exit(1);
  return p;
}

/** The squared distance of every cell to the nearest cell with m = 0 (Felzenszwalb and Huttenlocher 2012). */
static void distance(const Mask *m, float *d) {
  int n = W > H ? W : H, *v = zeros(n, 4);
  float *f = zeros(n, 4), *z = zeros(n + 1, 4), *o = zeros(n, 4);
  for (size_t i = 0; i < cells; i++) d[i] = m[i] ? 1e12f : 0;
  for (int pass = 0; pass < 2; pass++) { // the columns, then the rows
    int length = pass ? W : H, lines = pass ? H : W;
    for (int q = 0; q < lines; q++) {
#define AT(i) (pass ? (size_t)q * W + (i) : (size_t)(i) * W + q)
      for (int i = 0; i < length; i++) f[i] = d[AT(i)];
      int k = 0; // the lowest parabolas so far: their places v and the borders z between them
      v[0] = 0;
      z[0] = -1e30f;
      z[1] = 1e30f;
      for (int i = 1; i < length; i++) {
        float s;
        while (1) {
          s = (float)(((double)f[i] + (double)i * i - (double)f[v[k]] - (double)v[k] * v[k]) / (2.0 * i - 2.0 * v[k]));
          if (s > z[k] || k == 0) break;
          k--;
        }
        if (s <= z[k]) {
          v[0] = i;
        } else {
          v[++k] = i;
          z[k] = s;
        }
        z[k + 1] = 1e30f;
      }
      k = 0;
      for (int i = 0; i < length; i++) {
        while (z[k + 1] < i) k++;
        o[i] = f[v[k]] + (float)(i - v[k]) * (i - v[k]);
      }
      for (int i = 0; i < length; i++) d[AT(i)] = o[i];
    }
  }
  free(f), free(z), free(o), free(v);
}

/** The cells of m that a disc of radius r inside m covers. */
static void opening(const Mask *m, Mask *o, float r) {
  float *d = zeros(cells, 4);
  Mask *e = zeros(cells, 1);
  distance(m, d);
  for (size_t i = 0; i < cells; i++) e[i] = !(d[i] > r * r);
  distance(e, d);
  for (size_t i = 0; i < cells; i++) o[i] = d[i] <= r * r && m[i];
  free(d), free(e);
}

/** Marks the part of m (4 neighbours) that holds cell `from`; gives its number of cells. */
static long fill(const Mask *m, Mask *seen, int from) {
  static int *stack;
  if (!stack) stack = zeros(cells, 4);
  long top = 0, n = 0;
  stack[top++] = from;
  seen[from] = 1;
  while (top) {
    int c = stack[--top], x = c % W, y = c / W;
    n++;
    for (int k = 0; k < 4; k++) {
      int X = x + (k == 0) - (k == 1), Y = y + (k == 2) - (k == 3);
      if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
      int e = Y * W + X;
      if (m[e] && !seen[e]) {
        seen[e] = 1;
        stack[top++] = e;
      }
    }
  }
  return n;
}

static int byValue(const void *a, const void *b) {
  float x = *(float *)a, y = *(float *)b;
  return x < y ? -1 : x > y;
}

int main(int count, char **args) {
  float body = 10, wide = 8;
  for (int i = 2; i < count; i++) {
    if (!strncmp(args[i], "body=", 5)) body = atof(args[i] + 5);
    else if (!strncmp(args[i], "open=", 5)) wide = atof(args[i] + 5);
    else return fprintf(stderr, "unknown key %s\n", args[i]), 1;
  }
  FILE *f = count > 1 ? fopen(args[1], "rb") : 0;
  int head[8];
  if (!f || fread(head, 4, 8, f) != 8) return fprintf(stderr, "no dump\n"), 1;
  int w = head[5], h = head[6];
  W = w + 2 * PAD, H = h + 2 * PAD, cells = (size_t)W * H;
  float *n = zeros(cells, 4), *t = zeros(cells, 4); // agents and trail
  uint16_t *line = zeros(w, 2);
  for (int part = 0; part < 2; part++)
    for (int y = 0; y < h; y++) {
      if (fread(line, 2, w, f) != (size_t)w) return fprintf(stderr, "a short dump\n"), 1;
      for (int x = 0; x < w; x++) (part ? t : n)[(size_t)(y + PAD) * W + x + PAD] = line[x] * (part ? .005f : 1.0f);
    }
  fclose(f);

  // D: how far a cell lies behind the rim of the colony. Below 0 it lies outside.
  Mask *m = zeros(cells, 1), *outside = zeros(cells, 1);
  float *d = zeros(cells, 4), *D = zeros(cells, 4);
  for (size_t i = 0; i < cells; i++) m[i] = !(t[i] > .5f);
  distance(m, d);
  for (size_t i = 0; i < cells; i++) m[i] = d[i] > CLOSE * CLOSE;
  fill(m, outside, 0);
  for (size_t i = 0; i < cells; i++) m[i] = !outside[i];
  distance(m, D);
  long inside = 0, rim = 0, thick = 0;
  double all = 0;
  for (size_t i = 0; i < cells; i++) {
    D[i] = sqrtf(D[i]) - CLOSE;
    inside += D[i] > 0;
    rim += D[i] > 0 && D[i] <= 1;
    all += n[i];
  }

  // The kinds of cells
  Mask *b = zeros(cells, 1), *op = zeros(cells, 1), *op3 = zeros(cells, 1), *kind = zeros(cells, 1);
  for (size_t i = 0; i < cells; i++) thick += b[i] = t[i] > body;
  opening(b, op, wide);
  opening(b, op3, 3);
  for (size_t i = 0; i < cells; i++)
    kind[i] = op[i] && D[i] <= 40                          ? 1
              : op[i] && D[i] > 70                         ? 2
              : b[i] && !op3[i] && D[i] > 40               ? 3
              : t[i] > .5f && !op[i] && D[i] <= 40 && D[i] > 0 ? 4
                                                           : 0;
  Mask *seen = zeros(cells, 1);
  int heads = 0;
  for (size_t i = 0; i < cells; i++) m[i] = kind[i] == 1 && D[i] <= 25;
  for (size_t i = 0; i < cells; i++)
    if (m[i] && !seen[i]) heads += fill(m, seen, i) >= 60;
  const char *file = strrchr(args[1], '/');
  printf("{\"file\":\"%s\",\"step\":%d,\"inside\":%ld,\"rim\":%ld,\"count\":%.0f,\"body\":%.4f,\"heads\":%d",
         file ? file + 1 : args[1], head[2], inside, rim, all, thick / (double)inside, heads);

  const char *names[] = {"", "head", "tube", "net", "fringe"};
  for (int k = 1; k < 5; k++) {
    long area = 0, below = 0, hist[2000] = {0};
    double agents = 0, trail = 0;
    int median = 0;
    for (size_t i = 0; i < cells; i++)
      if (kind[i] == k) {
        area++;
        agents += n[i];
        trail += t[i];
        hist[(int)fminf(n[i], 1999)]++;
      }
    for (int i = 0; i < 2000; i++) {
      below += hist[i];
      if (below < .5 * area) median = i + 1;
    }
    double per = area ? area : 1;
    printf(",\"%s\":{\"cells\":%ld,\"share\":%.4f,\"mean\":%.3f,\"median\":%d,\"trail\":%.2f}", names[k], area,
           area / (double)inside, agents / per, median, trail / per);
  }

  long nearCells = 0;
  double nearAgents = 0;
  for (size_t i = 0; i < cells; i++)
    if (kind[i] == 2 && D[i] <= 120) nearCells++, nearAgents += n[i];
  printf(",\"near\":{\"cells\":%ld,\"mean\":%.3f}", nearCells, nearCells ? nearAgents / nearCells : 0);

  double ringN[RINGS] = {0}, ringA[RINGS] = {0}, ringP[RINGS] = {0}, ringB[RINGS] = {0};
  for (size_t i = 0; i < cells; i++) {
    int k = D[i] > 0 ? D[i] / RING : RINGS;
    if (k >= RINGS) continue;
    ringN[k] += n[i];
    ringA[k]++;
    ringP[k] += t[i] > .5f;
    ringB[k] += b[i];
  }
  const double *rings[] = {ringN, ringP, ringB};
  const char *ringNames[] = {"agents", "plasm", "thick"};
  for (int r = 0; r < 3; r++) {
    printf(",\"%s\":[", ringNames[r]);
    for (int k = 0; k < RINGS && ringA[k] > 200; k++) printf("%s%.4g", k ? "," : "", rings[r][k] / ringA[k]);
    printf("]");
  }

  // The outer band of a circle around the middle of the grid
  float reach[720];
  int G = head[1], cx = G / 2 - head[3] + PAD, cy = G / 2 - head[4] + PAD;
  for (int a = 0; a < 720; a++) {
    float c = cosf(a * 2 * (float)M_PI / 720), s = sinf(a * 2 * (float)M_PI / 720);
    reach[a] = 0;
    for (int q = G / 2 - 1; q > 0; q--) {
      int x = (int)floorf(cx + q * c), y = (int)floorf(cy + q * s);
      if (x < 0 || y < 0 || x >= W || y >= H || !(t[(size_t)y * W + x] > .5f)) continue;
      reach[a] = q;
      break;
    }
  }
  qsort(reach, 720, 4, byValue);
  double sum = 0, held = 0, ground = 0;
  for (size_t i = 0; i < cells; i++) {
    float r = hypotf((int)(i % W) - cx, (int)(i / W) - cy);
    if (r > reach[360] - BAND && r <= reach[360]) ground++;
    if (r > reach[360] - BAND && n[i] > 0) sum += n[i], held++;
  }
  printf(",\"radius\":%.0f,\"band\":[%.3f,%.3f]}\n", reach[360], sum / held, sum / ground);
  return 0;
}
