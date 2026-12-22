// The mean of the agents per cell for Detail from agents (ADR 0113): each frame that shows a new step takes the share
// V.gelFx.w of its agents. Mirrors `countMean` in ../../shaders/render.wgsl. It reads the mean of before and writes the
// other target (gl/backend.ts). Prepended with view.glsl.

void main() {
  ivec2 c = ivec2(floor(gl_FragCoord.xy));
  result = mix(texelFetch(agentMean, c, 0), agentCell(c), V.gelFx.w);
}
