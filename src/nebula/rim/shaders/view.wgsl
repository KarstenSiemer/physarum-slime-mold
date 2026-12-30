// The place of the eye for the next picture, between the last two steps.

@group(0) @binding(0) var<uniform> V: View;
@group(0) @binding(1) var<storage, read_write> C: Camera;

@compute @workgroup_size(1)
fn look() {
  let pivot = mix(C.pivot_before, C.pivot, V.blend);
  // Another middle only while nothing shows it.
  if (V.home <= 0.0) { C.middle = select(round(pivot / V.n) * V.n, vec3f(0.0), V.ball > 0.0); }
  let behind = mix(pivot, C.middle, V.home) - V.distance * V.now.forward;
  let eye = behind + V.aside.x * V.now.right + V.aside.y * V.now.up;
  C.eye_before = select(C.eye, eye, V.fresh > 0.0);
  C.eye = eye;
}
