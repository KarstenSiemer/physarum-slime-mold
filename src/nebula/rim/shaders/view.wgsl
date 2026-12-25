// The place of the eye for the next picture, between the last two steps.

@group(0) @binding(0) var<uniform> V: View;
@group(0) @binding(1) var<storage, read_write> C: Camera;

@compute @workgroup_size(1)
fn look() {
  let eye = mix(C.pivot_before, C.pivot, V.blend) - V.distance * V.now.forward;
  C.eye_before = select(C.eye, eye, V.fresh > 0.0);
  C.eye = eye;
}
