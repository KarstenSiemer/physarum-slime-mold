// A copy of the scene Closed rim on the CPU, with a room: the most agents that a cell may hold (ADR 0115).
//
//   clang -O2 -o research/worlds/out/room research/worlds/room.c -lm      (run.sh builds and runs it)
//   research/worlds/out/room name=a room=8 agents=603186 r0=200 seed=1 steps=1000 snap=500,1000
//
// The rules are those of docs/model.md 6.2, 6.12 and 7.3 to 7.8: moves first, edges that wrap around, one strain. The
// start and the random numbers are those of the app (init.wgsl, common.wgsl). Sine and cosine are polynomials here, so
// a run equals the app in its statistics and not in its bytes. The defaults (P below) are the scene without a room.
//
// Keys of the study:
//   room     the most agents in a cell, 0 for no limit. 1 is One agent per cell.
//   moves    order: the agents move one after the other, in random order, so a cell that an agent left is free at once.
//            exact: all move at once. A cell takes agents until it is full, counted with those of the start of the step.
//            one:   all move at once. A cell that is not full takes one agent per step, as a claim of the app does.
//            With room 1, exact and one are the same rule, that of the app.
//   blocked  turn: a blocked agent stays, lays no trail and gets a random heading (the app).
//            near: it takes the free cell nearest to its target, at most `reach` cells away. Its own cell counts as
//            free, unless own=0.
//   lays     1: a blocked agent lays its trail in its own cell. A test of the cause, no rule of the app.
//   disc     0: the thickness k comes from the trail of one cell (the app). r: from the mean trail in a disc of radius r.
//   births   0: none. n: every 3 steps an agent has a child in a cell beside it if at most n agents are in the 9 x 9
//            cells around it, until there are `cap` agents. Only without a room.
//
// At the steps of `snap`, and when the radius first reaches a value of `size`, it prints one line and writes
// <out>/<name>-t<step>.bin or -r<radius>.bin: 8 int32 (magic, grid, step, x0, y0, width, height, 0), then for the box
// around the colony the agents per cell and the trail times 200, both uint16.
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define TAU 6.28318530717959f
#define PI_F 3.14159265358979f
#define MAGIC 0x57524c44

typedef uint32_t u32;
enum { ORDER, EXACT, ONE };
enum { TURN, NEAR };

static struct {
  int grid;
  double agents, r0; // 0: 1.2 agents per cell, and a disc of 0.08 of the grid
  int seed, steps;
  float sensorAngle, rotationAngle, randomTurn;
  float sensor, sensorAdd, step, stepAdd, thick, look, uneven, crowd, decay, deposit; // the names of docs/model.md 6.12
  int room, moves, blocked;
  float reach;
  int own, lays, disc, births;
  double cap;
} P = {1536, 0, 0, 1, 1500, 37, 35, .06f, 1, 30, .3f, 4.7f, 30, 5, .7f, 64, .3f, 5, 0, ORDER, TURN, 3, 1, 0, 0, 0, 0};
#define MAX_STEP 8
#define MAX_SENSOR 64

static char name[256] = "run", out[512] = "research/worlds/out/runs";
static double snaps[64], sizes[64];
static int nsnap, nsize;

typedef struct {
  float x, y, h;
  u32 id;
} Agent;

static int G;
static size_t cells;
static long A;
static float *T, *next, *row, *K; // the trail, two buffers of the diffusion, the trail of the disc
static uint16_t *occ, *moved, *came; // agents per cell, those that moved into it, those that came from another cell
static double blockedMoves, moves; // since the last snapshot

// ---- The random numbers and the arithmetic of the app

static inline u32 pcg(u32 v) {
  u32 s = v * 747796405u + 2891336453u;
  u32 w = ((s >> ((s >> 28) + 4)) ^ s) * 277803737u;
  return (w >> 22) ^ w;
}
static inline float rnd(u32 *s) {
  *s = pcg(*s);
  return (float)(*s >> 8) * (1.0f / 16777216.0f);
}
static inline void sincos1(float a, float *s, float *c) { // sine and cosine, error about 1e-7
  float j = floorf(a * 0.63661977236758f + 0.5f);
  int q = (int)j & 3;
  float x = ((a - j * 1.5703125f) - j * 4.837512969970703125e-4f) - j * 7.54978995489188216e-8f, z = x * x;
  float ss = ((-1.9515295891e-4f * z + 8.3321608736e-3f) * z - 1.6666654611e-1f) * z * x + x;
  float cc = ((2.443315711809948e-5f * z - 1.388731625493765e-3f) * z + 4.166664568298827e-2f) * z * z - 0.5f * z + 1.0f;
  float S = (q & 1) ? cc : ss, C = (q & 1) ? ss : cc;
  *s = (q & 2) ? -S : S;
  *c = ((q + 1) & 2) ? -C : C;
}
static inline int wrap(int i) { return i < 0 ? i + G : i >= G ? i - G : i; }
static inline int cell(float x, float y) { return wrap((int)floorf(y)) * G + wrap((int)floorf(x)); }
static inline float wrapf(float x) {
  if (x < 0) {
    x += G;
    if (x >= G) x = nextafterf((float)G, 0);
  } else if (x >= G) {
    x -= G;
  }
  return x;
}

// ---- The fields

/** The mean of the trail over a disc of radius r around each cell. */
static void discMean(int r) {
  static float *sums; // sums along each row, with 64 cells more on both sides
  size_t w = G + 129;
  if (!sums) sums = malloc(G * w * sizeof(float));
  int half[64], area = 0;
  for (int d = -r; d <= r; d++) {
    half[d + r] = (int)floor(sqrt((r + .3) * (r + .3) - d * d));
    area += 2 * half[d + r] + 1;
  }
  for (int y = 0; y < G; y++) {
    float a = 0, *p = sums + y * w;
    for (int x = -64; x < G + 64; x++) {
      p[x + 64] = a;
      a += T[(size_t)y * G + wrap(x)];
    }
    p[G + 128] = a;
  }
  memset(K, 0, cells * sizeof(float));
  float inv = 1.0f / area;
  for (int y = 0; y < G; y++) {
    float *q = K + (size_t)y * G;
    for (int d = -r; d <= r; d++) {
      const float *p = sums + wrap(y + d) * w + 64, *b = p + half[d + r] + 1, *a = p - half[d + r];
      for (int x = 0; x < G; x++) q[x] += b[x] - a[x];
    }
    for (int x = 0; x < G; x++) q[x] *= inv;
  }
}

/** The mean over 3 x 3 cells, the decay, then the deposit of the agents that moved: the root of their number. */
static void diffuse(void) {
  float f = (1 - P.decay) / (3 * 3);
  for (int y = 0; y < G; y++) {
    float *t = T + (size_t)y * G, *o = row + (size_t)y * G;
    for (int x = 1; x < G - 1; x++) o[x] = t[x - 1] + t[x] + t[x + 1];
    o[0] = t[G - 1] + t[0] + t[1];
    o[G - 1] = t[G - 2] + t[G - 1] + t[0];
  }
  for (int y = 0; y < G; y++) {
    float *a = row + (size_t)wrap(y - 1) * G, *b = row + (size_t)y * G, *c = row + (size_t)wrap(y + 1) * G;
    float *o = next + (size_t)y * G;
    for (int x = 0; x < G; x++) o[x] = (a[x] + b[x] + c[x]) * f;
  }
  for (size_t c = 0; c < cells; c++) {
    float n = moved[c], q = n <= 1 || P.crowd <= 0 ? n : sqrtf(fminf(n, P.crowd));
    next[c] += q * P.deposit;
  }
  float *t = T;
  T = next;
  next = t;
}

/** k of docs/model.md 6.12: the trail at a point `look` cells ahead, over `thick`, from 0 to 1. */
static inline float thickness(float x, float y, float c, float s) {
  const float *f = P.disc ? K : T;
  float k = f[cell(x + P.look * c, y + P.look * s)] * (1.0f / P.thick);
  return k < 0 ? 0 : k > 1 ? 1 : k;
}

// ---- The agents

/** Turns every agent by its three sensors and gives the place where it wants to go. */
static void aim(Agent *g, float *nx, float *ny, float *nh, int step) {
  float SA = P.sensorAngle * PI_F / 180, RA = P.rotationAngle * PI_F / 180, cs = cosf(SA), sn = sinf(SA);
  u32 stream = pcg((u32)step ^ pcg((u32)P.seed ^ 0u));
  if (P.disc) discMean(P.disc);
  for (long i = 0; i < A; i++) {
    Agent *a = g + i;
    u32 s = pcg(a->id ^ stream);
    float S, Q, h = a->h;
    sincos1(h, &S, &Q);
    if (step > 0) { // the first step has no trail to read
      float k = thickness(a->x, a->y, Q, S), so = P.sensor + P.sensorAdd * (k * k * k);
      if (so > MAX_SENSOR) so = MAX_SENSOR;
      float lc = Q * cs + S * sn, ls = S * cs - Q * sn, rc = Q * cs - S * sn, rs = S * cs + Q * sn;
      float f = T[cell(a->x + so * Q, a->y + so * S)];
      float l = T[cell(a->x + so * lc, a->y + so * ls)], r = T[cell(a->x + so * rc, a->y + so * rs)];
      float h0 = h;
      if (f > l && f > r) {
      } else if (f < l && f < r) {
        h += rnd(&s) < .5f ? RA : -RA;
      } else if (l < r) {
        h += RA;
      } else if (r < l) {
        h -= RA;
      }
      if (rnd(&s) < P.randomTurn) h = rnd(&s) * TAU;
      if (h != h0) {
        h -= TAU * floorf(h / TAU);
        sincos1(h, &S, &Q);
      }
    }
    float k = thickness(a->x, a->y, Q, S);
    float st = (P.step + P.stepAdd * k) * (1 + P.uneven * (2 * rnd(&s) - 1));
    if (st > MAX_STEP) st = MAX_STEP;
    nx[i] = a->x + st * Q;
    ny[i] = a->y + st * S;
    nh[i] = h;
  }
}

/** Moves without a room: every agent goes where it wants. */
static void moveFree(Agent *g, const float *nx, const float *ny, const float *nh) {
  memset(occ, 0, cells * sizeof *occ);
  for (long i = 0; i < A; i++) {
    Agent *a = g + i;
    a->x = wrapf(nx[i]);
    a->y = wrapf(ny[i]);
    a->h = nh[i];
    int c = cell(a->x, a->y);
    moved[c]++;
    occ[c]++;
  }
}

/** Whether cell c takes one more agent now. In the two ways `at once`, occ holds the start of the step. */
static inline int hasRoom(int c) {
  if (P.moves == ONE) return occ[c] < P.room && came[c] < 1;
  if (P.moves == EXACT) return occ[c] + came[c] < P.room;
  return occ[c] < P.room;
}

/** Moves with a room: chunks of 8 agents in random order. That order also decides who wins a cell. */
static void moveRoom(Agent *g, const float *nx, const float *ny, const float *nh, int step) {
  static u32 *order;
  static int dx[4000], dy[4000], near;
  long chunks = (A + 7) / 8;
  if (!order) {
    order = malloc(chunks * sizeof *order);
    for (long i = 0; i < chunks; i++) order[i] = i;
    int R = ceilf(P.reach);
    for (int d2 = 1; d2 <= P.reach * P.reach; d2++)
      for (int y = -R; y <= R; y++)
        for (int x = -R; x <= R; x++)
          if (x * x + y * y == d2) {
            dx[near] = x;
            dy[near++] = y;
          }
  }
  u32 rs = pcg((u32)P.seed * 7919u + step * 2u + 1u);
  for (long i = chunks - 1; i > 0; i--) {
    rs = pcg(rs);
    u32 j = (u32)(((uint64_t)rs * (i + 1)) >> 32), t = order[i];
    order[i] = order[j];
    order[j] = t;
  }
  memset(came, 0, cells * sizeof *came);
  for (long q = 0; q < chunks; q++) {
    long b = (long)order[q] * 8;
    int back = order[q ? q - 1 : 0] & 1; // every other chunk, by chance, runs backwards
    for (int e = 0; e < 8; e++) {
      long i = b + (back ? 7 - e : e);
      if (i >= A) continue;
      Agent *a = g + i;
      float X = nx[i], Y = ny[i];
      int from = cell(a->x, a->y), to = cell(X, Y), ok = to == from || hasRoom(to);
      moves++;
      if (!ok) blockedMoves++;
      if (!ok && P.blocked == NEAR) {
        // From the nearest cell outward. A random mirror image of the list takes no side among equal distances.
        int bx = (int)floorf(X), by = (int)floorf(Y);
        u32 z = pcg(a->id ^ (u32)step * 2654435761u);
        int m1 = z & 256 ? 1 : -1, m2 = z & 512 ? 1 : -1;
        for (int k = 0; k < near; k++) {
          int ax = z & 1024 ? dx[k] * m1 : dy[k] * m1, ay = z & 1024 ? dy[k] * m2 : dx[k] * m2;
          int c = wrap(by + ay) * G + wrap(bx + ax);
          if (c == from ? P.own : hasRoom(c)) {
            X = bx + ax + .5f;
            Y = by + ay + .5f;
            to = c;
            ok = 1;
            break;
          }
        }
      }
      if (!ok) {
        u32 s = pcg(a->id ^ pcg((u32)step ^ pcg((u32)P.seed ^ 3u)));
        a->h = rnd(&s) * TAU;
        if (P.lays) moved[from]++;
        continue;
      }
      if (to != from) {
        if (P.moves == ORDER) {
          occ[to]++;
          occ[from]--;
        } else {
          came[to]++;
        }
      }
      a->x = wrapf(X);
      a->y = wrapf(Y);
      a->h = nh[i];
      moved[to]++;
    }
  }
  if (P.moves != ORDER) {
    memset(occ, 0, cells * sizeof *occ);
    for (long i = 0; i < A; i++) occ[cell(g[i].x, g[i].y)]++;
  }
}

/** Births (key `births`): the count of a parent holds all agents in 9 x 9 cells, itself too, before the births. */
static void breed(Agent *g, int step) {
  static int *rows, *sum;
  if (!rows) {
    rows = malloc(cells * sizeof(int));
    sum = malloc(cells * sizeof(int));
  }
  for (int y = 0; y < G; y++)
    for (int x = 0; x < G; x++) {
      int n = 0;
      for (int d = -4; d <= 4; d++) n += occ[(size_t)y * G + wrap(x + d)];
      rows[(size_t)y * G + x] = n;
    }
  for (int y = 0; y < G; y++)
    for (int x = 0; x < G; x++) {
      int n = 0;
      for (int d = -4; d <= 4; d++) n += rows[(size_t)wrap(y + d) * G + x];
      sum[(size_t)y * G + x] = n;
    }
  long parents = A;
  for (long i = 0; i < parents && A < (long)P.cap; i++) {
    if (sum[cell(g[i].x, g[i].y)] > P.births) continue;
    u32 s = pcg(g[i].id ^ pcg((u32)step ^ pcg((u32)P.seed ^ 4u)));
    int d = rnd(&s) * 8;
    if (d > 3) d++; // one of the 8 cells around the parent
    float x = wrap((int)g[i].x + d % 3 - 1) + rnd(&s) * .99f, y = wrap((int)g[i].y + d / 3 - 1) + rnd(&s) * .99f;
    g[A] = (Agent){x, y, rnd(&s) * TAU, (u32)A};
    occ[cell(x, y)]++;
    A++;
  }
}

// ---- The output

static int byValue(const void *a, const void *b) {
  float x = *(float *)a, y = *(float *)b;
  return x < y ? -1 : x > y;
}
/** The median over 1,440 rays of the farthest cell with an agent, and the measure `closed` of closed-rim.py. */
static double radius(double *closed) {
  float r[1440], s[1440];
  int mid = G / 2, ok = 0;
  for (int i = 0; i < 1440; i++) {
    double a = i * 2 * M_PI / 1440, ca = cos(a), sa = sin(a);
    r[i] = 0;
    for (int d = mid - 2; d > 0; d--)
      if (occ[(size_t)(int)(mid + sa * d) * G + (int)(mid + ca * d)]) {
        r[i] = d;
        break;
      }
  }
  memcpy(s, r, sizeof r);
  qsort(s, 1440, 4, byValue);
  double med = s[720];
  for (int i = 0; i < 1440; i++) {
    float m = 0;
    for (int k = -20; k <= 20; k++) m = fmaxf(m, r[(i + k + 1440) % 1440]);
    ok += r[i] > m - .06 * med;
  }
  if (closed) *closed = ok / 1440.0;
  return med;
}

static void snapshot(int step, const char *tag) {
  double sum = 0, most = 0, closed, r = radius(&closed);
  long held = 0, occupied = 0, full = 0;
  int x0 = G, x1 = 0, y0 = G, y1 = 0;
  for (size_t c = 0; c < cells; c++) {
    sum += T[c];
    most = fmax(most, T[c]);
    held += T[c] > .5f;
    occupied += occ[c] > 0;
    if (occ[c] > full) full = occ[c];
    if (occ[c] || T[c] > .1f) {
      int x = c % G, y = c / G;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  printf("%s step %d %s agents %ld sum %.0f max %.2f held %.5f heldcells %ld occupied %ld nmax %ld radius %.0f "
         "closed %.3f blocked %.3f\n",
         name, step, tag, A, sum, most, held / (double)cells, held, occupied, full, r, closed,
         moves ? blockedMoves / moves : 0);
  fflush(stdout);
  x0 = x0 > 4 ? x0 - 4 : 0;
  y0 = y0 > 4 ? y0 - 4 : 0;
  x1 = x1 < G - 5 ? x1 + 4 : G - 1;
  y1 = y1 < G - 5 ? y1 + 4 : G - 1;
  char file[900];
  snprintf(file, 900, "%s/%s-%s.bin", out, name, tag);
  FILE *f = fopen(file, "wb");
  if (!f) {
    fprintf(stderr, "cannot write %s\n", file);
    exit(1);
  }
  int w = x1 - x0 + 1, head[8] = {MAGIC, G, step, x0, y0, w, y1 - y0 + 1, 0};
  fwrite(head, 4, 8, f);
  for (int y = y0; y <= y1; y++) fwrite(occ + (size_t)y * G + x0, 2, w, f);
  uint16_t *line = malloc(w * 2);
  for (int y = y0; y <= y1; y++) {
    for (int x = 0; x < w; x++) line[x] = (uint16_t)fminf(65535, T[(size_t)y * G + x0 + x] * 200 + .5f);
    fwrite(line, 2, w, f);
  }
  free(line);
  fclose(f);
}

// ---- The run

static int choice(const char *v, const char *a, const char *b, const char *c) {
  if (!strcmp(v, a)) return 0;
  if (!strcmp(v, b)) return 1;
  if (c && !strcmp(v, c)) return 2;
  fprintf(stderr, "unknown value %s\n", v);
  exit(1);
}
static int list(char *v, double *to) {
  int n = 0;
  for (char *t = strtok(v, ","); t && n < 64; t = strtok(0, ",")) to[n++] = atof(t);
  return n;
}
#define KEY(k) else if (!strcmp(a, #k)) P.k = atof(v);

static void arguments(int count, char **args) {
  for (int i = 1; i < count; i++) {
    char *a = args[i], *v = strchr(a, '=');
    if (!v) {
      fprintf(stderr, "not key=value: %s\n", a);
      exit(1);
    }
    *v++ = 0;
    if (!strcmp(a, "name")) snprintf(name, sizeof name, "%s", v);
    else if (!strcmp(a, "out")) snprintf(out, sizeof out, "%s", v);
    else if (!strcmp(a, "snap")) nsnap = list(v, snaps);
    else if (!strcmp(a, "size")) nsize = list(v, sizes);
    else if (!strcmp(a, "moves")) P.moves = choice(v, "order", "exact", "one");
    else if (!strcmp(a, "blocked")) P.blocked = choice(v, "turn", "near", 0);
    KEY(grid) KEY(agents) KEY(r0) KEY(seed) KEY(steps) KEY(sensorAngle) KEY(rotationAngle) KEY(randomTurn) KEY(sensor)
    KEY(sensorAdd) KEY(step) KEY(stepAdd) KEY(thick) KEY(look) KEY(uneven) KEY(crowd) KEY(decay) KEY(deposit) KEY(room)
    KEY(reach) KEY(own) KEY(lays) KEY(disc) KEY(births) KEY(cap)
    else {
      fprintf(stderr, "unknown key %s\n", a);
      exit(1);
    }
  }
  if (P.births && P.room) {
    fprintf(stderr, "births run only without a room\n");
    exit(1);
  }
}

/** The start disc. An agent draws a new place, at most 256 times, while its cell is full; the rest is left out. */
static void start(Agent *g) {
  long lost = 0;
  for (long i = 0; i < A; i++) {
    int ok = 0;
    for (u32 r = 0; r < 256 && !ok; r++) {
      u32 s = pcg((u32)i ^ pcg(0 ^ pcg((u32)P.seed ^ (7u + r * 0x10000u))));
      float h = rnd(&s) * TAU, q = sqrtf(rnd(&s)), a = rnd(&s) * TAU, S, Q;
      sincos1(a, &S, &Q);
      Agent t = {G * .5f + (float)P.r0 * q * Q, G * .5f + (float)P.r0 * q * S, h, (u32)i};
      int c = cell(t.x, t.y);
      if (P.room && occ[c] >= P.room) continue;
      occ[c]++;
      g[i - lost] = t;
      ok = 1;
    }
    if (!ok) lost++;
  }
  A -= lost;
  printf("%s agents %ld (no place for %ld) r0 %.1f, %.3f per cell of the disc\n", name, A, lost, P.r0,
         A / (M_PI * P.r0 * P.r0));
}

/** Sorts the agents by tiles of 32 x 32 cells. The memory is then read in order, which is much faster. */
static void sortTiles(Agent **g, Agent **g2) {
  int across = (G + 31) / 32;
  long tiles = (long)across * across, *at = calloc(tiles + 1, sizeof(long));
  for (long i = 0; i < A; i++) at[((int)(*g)[i].y / 32) * across + (int)(*g)[i].x / 32 + 1]++;
  for (long t = 0; t < tiles; t++) at[t + 1] += at[t];
  for (long i = 0; i < A; i++) (*g2)[at[((int)(*g)[i].y / 32) * across + (int)(*g)[i].x / 32]++] = (*g)[i];
  Agent *t = *g;
  *g = *g2;
  *g2 = t;
  free(at);
}

int main(int count, char **args) {
  arguments(count, args);
  G = P.grid;
  cells = (size_t)G * G;
  A = P.agents > 0 ? (long)P.agents : lround(1.2 * (double)cells);
  if (P.r0 <= 0) P.r0 = .08 * G;
  long most = P.births && P.cap > A ? (long)P.cap : A;
  T = calloc(cells, 4), next = calloc(cells, 4), row = calloc(cells, 4), K = calloc(cells, 4);
  occ = calloc(cells, 2), moved = calloc(cells, 2), came = calloc(cells, 2);
  Agent *g = malloc(most * sizeof(Agent)), *g2 = malloc(most * sizeof(Agent));
  float *nx = malloc(most * 4), *ny = malloc(most * 4), *nh = malloc(most * 4);
  start(g);
  int si = 0, zi = 0;
  for (int step = 0; step < P.steps; step++) {
    if (step % 20 == 0) sortTiles(&g, &g2);
    aim(g, nx, ny, nh, step);
    memset(moved, 0, cells * sizeof *moved);
    if (P.room) moveRoom(g, nx, ny, nh, step);
    else moveFree(g, nx, ny, nh);
    diffuse();
    if (P.births && step % 3 == 0) breed(g, step);
    int s = step + 1;
    char tag[32];
    if (si < nsnap && snaps[si] == s) {
      snprintf(tag, 32, "t%05d", s);
      snapshot(s, tag);
      si++;
      blockedMoves = moves = 0;
    }
    if (zi < nsize && s % 10 == 0) {
      double r = radius(0);
      for (; zi < nsize && r >= sizes[zi]; zi++) {
        snprintf(tag, 32, "r%04d", (int)sizes[zi]);
        snapshot(s, tag);
      }
    }
  }
  return 0;
}
