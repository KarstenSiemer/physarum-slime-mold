// The layer of a slime circuit for Save PNG (ADR 0122). The engine gives the picture of the simulation only, so the bright
// tube, the lamps, the names and the result are drawn over it once more, from the page as it is at the click.
import { HALO } from './circuit-text';

/** The layer on the page now: CircuitLayer.svelte sets it. */
export const layer: { now: HTMLElement | undefined } = { now: undefined };

type Ctx = OffscreenCanvasRenderingContext2D;

/** The text of an element in the middle of its box, on the box with its background. */
function drawText(ctx: Ctx, el: Element) {
  const [box, style] = [el.getBoundingClientRect(), getComputedStyle(el)];
  ctx.fillStyle = style.backgroundColor;
  ctx.beginPath();
  ctx.roundRect(box.x, box.y, box.width, box.height, Math.min(box.height / 2, parseFloat(style.borderRadius) || 0));
  ctx.fill();
  ctx.fillStyle = style.color;
  ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  ctx.fillText(el.textContent.trim(), box.x + box.width / 2, box.y + box.height / 2);
}

/** A drawing of circles, paths and texts with the colors of the page. */
function drawSvg(ctx: Ctx, svg: SVGSVGElement) {
  const box = svg.getBoundingClientRect();
  ctx.save();
  ctx.translate(box.x, box.y);
  ctx.scale(box.width / svg.viewBox.baseVal.width, box.height / svg.viewBox.baseVal.height);
  for (const part of svg.children) {
    const style = getComputedStyle(part);
    ctx.fillStyle = style.fill;
    const n = (name: string) => Number(part.getAttribute(name));
    if (part.tagName === 'text') {
      ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      ctx.fillText(part.textContent.trim(), n('x'), n('y'));
      continue;
    }
    const path = new Path2D(part.getAttribute('d') ?? undefined);
    if (part.tagName === 'circle') path.arc(n('cx'), n('cy'), n('r'), 0, 2 * Math.PI);
    if (style.fill !== 'none') ctx.fill(path);
    if (style.stroke === 'none') continue;
    ctx.strokeStyle = style.stroke;
    ctx.lineWidth = parseFloat(style.strokeWidth);
    [ctx.lineCap, ctx.lineJoin] = ['round', 'round'];
    ctx.stroke(path);
  }
  ctx.restore();
}

/** The layer as a picture of `width` × `height` pixels; undefined in a scene without one. */
export function drawLayer(width: number, height: number): OffscreenCanvas | undefined {
  const root = layer.now;
  const out = new OffscreenCanvas(width, height);
  const ctx = out.getContext('2d');
  if (!root || !ctx) return undefined;
  const page = root.getBoundingClientRect();
  ctx.scale(width / page.width, height / page.height);
  ctx.translate(-page.x, -page.y);
  [ctx.textAlign, ctx.textBaseline] = ['center', 'middle'];
  for (const el of root.querySelectorAll('canvas, .halo, svg, .name, .result strong, .phase')) {
    const box = el.getBoundingClientRect();
    if (el instanceof HTMLCanvasElement) ctx.drawImage(el, box.x, box.y, box.width, box.height);
    else if (el instanceof SVGSVGElement) drawSvg(ctx, el);
    else if (el.classList.contains('halo')) {
      const [x, y, r] = [box.x + box.width / 2, box.y + box.height / 2, box.width / 2];
      const halo = ctx.createRadialGradient(x, y, 0, x, y, r);
      for (const [share, color] of HALO) halo.addColorStop(share, color);
      ctx.globalAlpha = Number(getComputedStyle(el).opacity);
      ctx.fillStyle = halo;
      ctx.fillRect(box.x, box.y, box.width, box.height);
      ctx.globalAlpha = 1;
    } else drawText(ctx, el);
  }
  return out;
}

/** A saved picture with the layer over it. */
export async function withLayer(picture: Blob, over: OffscreenCanvas): Promise<Blob> {
  const under = await createImageBitmap(picture);
  const out = new OffscreenCanvas(under.width, under.height);
  const ctx = out.getContext('2d');
  if (!ctx) return picture;
  ctx.drawImage(under, 0, 0);
  ctx.drawImage(over, 0, 0, under.width, under.height);
  under.close();
  return out.convertToBlob({ type: 'image/png' });
}
