// What the flight and the picture share.

struct Camera {
  pivot: vec3f, // seen from the middle of the box, in cells; the eye looks at it
  pivot_before: vec3f, // one step before
  velocity: vec3f, // cells per step
  eye: vec3f, // of this picture and of the last one
  eye_before: vec3f,
  middle: vec3f, // of the colony that a pinned camera looks at: the volume repeats, so the nearest one
}

struct Axes {
  right: vec3f,
  focal: f32, // pixels per unit of x / depth
  up: vec3f,
  width: f32, // pixels of the picture
  forward: vec3f,
  height: f32,
}

struct View {
  now: Axes,
  before: Axes,
  rays: vec2f, // size of the picture of the rays
  shift: vec2f, // where in its place, 0 to 1, a ray runs in this picture
  blend: f32, // how far the time is from the last step but one to the last
  distance: f32,
  n: f32,
  lead: f32, // 0 to 1, another one for each picture: how much later the rays read
  near: f32, // nothing shows nearer than this, and it is full light after `open` more cells
  open: f32,
  far: f32,
  fog: f32,
  ball: f32, // radius of the round window around the box, in cells; 0: no window, the volume repeats
  stride: f32, // cells between two reads along a ray
  dens: f32, // how much light a cell takes away
  least: f32, // the least trail that shines
  warm: f32, // the trail with the warmest colour
  shade: f32,
  dark: f32,
  gain: f32,
  keep: f32, // share of the last picture that stays
  glow: f32,
  stars: f32,
  clouds: f32,
  seed: f32,
  begin: f32, // 0 to 1: the net comes out of the dark
  fresh: f32, // 1: there is no last picture
  edge: f32, // how much of the wide density the trail must pass to shine
  rim: f32, // light at the rim of a tube, and the shine of its wet skin
  wet: f32,
  firm: f32,
  skin: f32, // the slope against the trail where a tube ends
  colors: array<vec4f, 7>, // from thin trail to the thickest, and at last the colour of young parts
  aside: vec2f, // cells that the eye goes to the right and up, so that the colony shows beside an open text
  home: f32, // 0: the eye looks at the pivot, 1: at the middle
}
const TAU = 6.2831853;
