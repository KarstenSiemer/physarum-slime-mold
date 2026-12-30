// The shape of a net from the maps of run.gpu.test.ts (`maps`): 4 bytes per cell: flow memory (log), supply (log), trail, food.
//   cc -O2 -o measure research/joined-rules/measure.c -lm
//   ./measure <side> <map.bin> [<map.bin> ...]     maps of one run in the order of their steps
// tube      cells with a trail of at least 4, about what the picture shows, in thousands
// foods     the most foods in one piece
// loose     pieces of 6 cells and more without a food; crumbs: those below 60 cells; share: their part of all tube cells in percent
// ends      loose ends of the pieces with a food: ends of the middle line whose twig is at least 5 cells long
// thick     cells in tubes at least 11 cells wide, in thousands
// fringe    percent of the ground 2 to 10 cells beside a thick tube that thin tubes cover; inside: the same share for the
//           rest of the ground within 60 cells of a thick tube
// starved   percent of the tube cells whose flow memory is below 0.01
// mid       percent of the starved cells that lie more than 12 cells from a loose end (they die in the middle of a tube)
// new       cells of tube more than 4 cells from any tube of the map before, in thousands
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#ifndef LEAST
#define LEAST 4 // the trail from which the picture shows plasm
#endif
static int S, C;
#define EACH8 for (int dy = -1; dy <= 1; dy++) for (int dx = -1; dx <= 1; dx++) if (dx || dy)
// The cells within r of a set.
static void grow(const unsigned char *in, unsigned char *out, int r) {
  memset(out, 0, C);
  for (int y = 0; y < S; y++) for (int x = 0; x < S; x++) {
    if (!in[y * S + x]) continue;
    int edge = x == 0 || y == 0 || x == S - 1 || y == S - 1 || !in[y * S + x - 1] || !in[y * S + x + 1] || !in[(y - 1) * S + x] || !in[(y + 1) * S + x];
    if (!edge) { out[y * S + x] = 1; continue; }
    for (int v = -r; v <= r; v++) for (int u = -r; u <= r; u++)
      if (u * u + v * v <= r * r && x + u >= 0 && y + v >= 0 && x + u < S && y + v < S) out[(y + v) * S + x + u] = 1;
  }
}
static int around(const unsigned char *m, int c, int *p) {
  static const int o[8][2] = {{0,-1},{1,-1},{1,0},{1,1},{0,1},{-1,1},{-1,0},{-1,-1}};
  int n = 0;
  for (int k = 0; k < 8; k++) { p[k] = m[c + o[k][1] * S + o[k][0]]; n += p[k]; }
  return n;
}
// The middle lines (Zhang and Suen 1984).
static void thin(unsigned char *m) {
  int *kill = malloc(sizeof(int) * C), again = 1;
  while (again) {
    again = 0;
    for (int half = 0; half < 2; half++) {
      int k = 0;
      for (int y = 1; y < S - 1; y++) for (int x = 1; x < S - 1; x++) {
        int c = y * S + x, p[8];
        if (!m[c]) continue;
        int n = around(m, c, p), a = 0;
        if (n < 2 || n > 6) continue;
        for (int i = 0; i < 8; i++) a += !p[i] && p[(i + 1) % 8];
        if (a != 1) continue;
        if (half == 0 ? (p[0] && p[2] && p[4]) || (p[2] && p[4] && p[6]) : (p[0] && p[2] && p[6]) || (p[0] && p[4] && p[6])) continue;
        kill[k++] = c;
      }
      for (int i = 0; i < k; i++) m[kill[i]] = 0;
      if (k) again = 1;
    }
  }
  free(kill);
}
int main(int argc, char **argv) {
  S = atoi(argv[1]); C = S * S;
  unsigned char *map = malloc(4 * C), *tube = calloc(C, 1), *near = malloc(C), *line = malloc(C), *thick = malloc(C), *a = malloc(C), *b = malloc(C), *ends = malloc(C), *ring = malloc(C), *wide = malloc(C);
  int *piece = malloc(sizeof(int) * C), *stack = malloc(sizeof(int) * C), have = 0;
  printf("%-34s %6s %5s %6s %6s %5s %5s %5s %6s %6s %7s %5s %5s\n", "map", "tube", "foods", "loose", "crumbs", "share", "ends", "thick", "fringe", "inside", "starved", "mid", "new");
  for (int f = 2; f < argc; f++) {
    FILE *in = fopen(argv[f], "rb");
    if (!in || fread(map, 4, C, in) != (size_t)C) { fprintf(stderr, "no map %s\n", argv[f]); return 1; }
    fclose(in);
    if (have) grow(tube, near, 4);
    int n = 0, fresh = 0;
    for (int c = 0; c < C; c++) {
      int x = c % S, y = c / S;
      tube[c] = map[4 * c + 2] >= 8 * LEAST && x > 0 && y > 0 && x < S - 1 && y < S - 1;
      n += tube[c];
      fresh += have && tube[c] && !near[c];
    }
    // The pieces.
    memset(piece, 0, sizeof(int) * C);
    int id = 0, loose = 0, crumbs = 0, looseCells = 0, foods = 0;
    static unsigned char fed[1000000];
    memset(fed, 0, sizeof fed);
    for (int s = 0; s < C; s++) {
      if (!tube[s] || piece[s]) continue;
      id++;
      int top = 0, size = 0; unsigned long long seen = 0;
      stack[top++] = s; piece[s] = id;
      while (top) {
        int c = stack[--top]; size++;
        if (map[4 * c + 3]) seen |= 1ull << map[4 * c + 3];
        EACH8 { int o = c + dy * S + dx; if (tube[o] && !piece[o]) { piece[o] = id; stack[top++] = o; } }
      }
      int k = __builtin_popcountll(seen);
      if (k > foods) foods = k;
      if (id < 1000000) fed[id] = k > 0;
      if (!k && size >= 6) { loose++; crumbs += size < 60; looseCells += size; }
    }
    // The loose ends: from an end along the middle line to a junction.
    memcpy(line, tube, C); thin(line);
    memset(ends, 0, C);
    int e = 0;
    for (int c = 0; c < C; c++) {
      int p[8];
      if (!line[c] || around(line, c, p) != 1) continue;
      int len = 0, at = c, from = -1;
      for (;;) {
        int next = -1, k = around(line, at, p);
        if (k > 2 || len > 40) break;
        EACH8 { int o = at + dy * S + dx; if (line[o] && o != from) next = o; }
        if (next < 0) break;
        from = at; at = next; len++;
      }
      if (len < 5) continue;
      ends[c] = 1;
      e += fed[piece[c]] && !map[4 * c + 3];
    }
    // Thick tubes: what is left after taking 5 cells off, grown back.
    for (int c = 0; c < C; c++) a[c] = !tube[c];
    grow(a, b, 5);
    for (int c = 0; c < C; c++) a[c] = !b[c];
    grow(a, thick, 6);
    grow(a, ring, 16); grow(a, b, 8); grow(a, wide, 70);
    int nt = 0, rn = 0, rc = 0, on = 0, oc = 0, st = 0, mid = 0;
    grow(ends, near, 12);
    for (int c = 0; c < C; c++) {
      nt += thick[c] && tube[c];
      if (ring[c] && !b[c]) { rn++; rc += tube[c]; }
      else if (wide[c] && !b[c]) { on++; oc += tube[c]; }
      if (tube[c] && map[4 * c] < 128) { st++; mid += !near[c]; }
    }
    char *name = strrchr(argv[f], '/'); name = name ? name + 1 : argv[f];
    printf("%-34.34s %6.1f %5d %6d %6d %5.1f %5d %5.1f %6.1f %6.1f %7.1f %5.1f %5.1f\n", name, n / 1e3, foods, loose, crumbs, 100.0 * looseCells / (n ? n : 1), e, nt / 1e3, 100.0 * rc / (rn ? rn : 1), 100.0 * oc / (on ? on : 1), 100.0 * st / (n ? n : 1), 100.0 * mid / (st ? st : 1), fresh / 1e3);
    have = 1;
  }
  return 0;
}
