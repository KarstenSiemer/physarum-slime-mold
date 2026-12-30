// The camera on the graphics card. It must know where the net is dense, and a way back to the processor takes some
// pictures: a film and a live view would then see different flights. Here it moves on once per step of the agents.

@group(0) @binding(0) var<uniform> S: Step;
@group(0) @binding(1) var<storage, read_write> C: Camera;
@group(0) @binding(2) var wide: texture_3d<f32>;
@group(0) @binding(3) var smp: sampler;

fn dense(p: vec3f) -> f32 {
  return textureSampleLevel(wide, smp, p / f32(S.n) + 0.5, 0.0).x;
}
/** The way to where the net gets denser. */
fn slope(p: vec3f, reach: f32) -> vec3f {
  let e = vec2f(reach, 0.0);
  return vec3f(
    dense(p + e.xyy) - dense(p - e.xyy),
    dense(p + e.yxy) - dense(p - e.yxy),
    dense(p + e.yyx) - dense(p - e.yyx),
  );
}

/**
 * The emptiest way across the view, from the middle of the colony. There the tubes are thickest: a camera that goes in
 * straight sees only a wall. Of 16 ways the one with the least trail at its end and before it.
 */
fn emptiest() -> vec3f {
  let unit = f32(S.n) / 224.0;
  let a = normalize(cross(S.ahead, select(vec3f(0.0, 1.0, 0.0), vec3f(1.0, 0.0, 0.0), abs(S.ahead.y) > 0.8)));
  let b = cross(S.ahead, a);
  var best = vec3f(0.0);
  var least = 1e9;
  for (var k = 0u; k < 16u; k++) {
    let angle = TAU * f32(k) / 16.0;
    let way = cos(angle) * a + sin(angle) * b;
    var sum = 0.0;
    for (var i = 1; i <= 4; i++) {
      for (var j = -1; j <= 3; j++) {
        sum += dense(C.pivot + unit * (18.0 * f32(i) * way - 20.0 * f32(j) * S.ahead));
      }
    }
    // It keeps to a way that it took.
    sum *= 1.0 - 0.4 * clamp(dot(way, C.velocity), -1.0, 1.0);
    if (sum < least) {
      least = sum;
      best = way;
    }
  }
  return best;
}

@compute @workgroup_size(1)
fn go() {
  if (S.step == 0u) {
    C.pivot = vec3f(0.0);
    C.velocity = vec3f(0.0);
    C.middle = vec3f(0.0);
  }
  C.pivot_before = C.pivot;
  // Very far from the start the numbers get coarse. The volume repeats, so whole boxes can go.
  let far = 4.0 * f32(S.n);
  let back = select(vec3f(0.0), sign(C.pivot) * far, abs(C.pivot) > vec3f(far));
  C.pivot_before -= back;
  C.eye -= back;
  C.eye_before -= back;
  C.middle -= back;
  var to = S.speed * S.way;
  if (S.aside > 0.0) { to += S.aside * emptiest(); }
  if (S.dodge > 0.0) {
    let eye = C.pivot_before - S.distance * S.ahead;
    // Away from what is near, and to the side of what comes.
    var push = slope(eye, 7.0);
    push += 0.8 * slope(eye + 12.0 * S.way, 7.0);
    // A big body near by: its middle can be so dense that the short reads see no slope.
    push += 1.4 * slope(eye + 8.0 * S.way, 20.0);
    var side = 1.2 * slope(eye + 26.0 * S.way, 10.0) + 0.8 * slope(eye + 44.0 * S.way, 14.0);
    side -= S.way * dot(side, S.way);
    push += side;
    to -= push * (S.dodge / (length(push) + 1.5));
  }
  C.velocity = mix(C.velocity, to, S.settle);
  C.pivot = C.pivot_before + C.velocity;
}
