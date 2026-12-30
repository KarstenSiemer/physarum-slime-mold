// The layers over the simulation for Save PNG and for a film (ADR 0122, ADR 0123): the rails with their credit, the light
// and the lamps of a circuit, the lamps of the slime gate, and the names, when they show. The engine gives the picture of
// the simulation only, so the layers are drawn over it once more, from the page as it is.
import { HALO } from '../circuit-text';

/** A layer on the page. Its component adds it to `layers`. */
export interface Layer {
  readonly root: HTMLElement;
  /**
   * Brings the layer to the state of the simulation as it is now, and `ms` of the film further: it reads the run and waits
   * for the answer. While a film is made, the layer does nothing by itself.
   */
  advance(ms: number): Promise<void>;
}

export const layers = new Set<Layer>();

type Ctx = OffscreenCanvasRenderingContext2D;

/** Distance of the credit of the rails from the corner of a picture, in CSS pixels. */
const CORNER = 10;

/** The text of an element in the middle of its box, on the box with its background. `k`: the scale of its layer. */
function drawText(ctx: Ctx, el: Element, box: DOMRect, k: number) {
  const style = getComputedStyle(el);
  ctx.fillStyle = style.backgroundColor;
  ctx.beginPath();
  const round = k * (parseFloat(style.borderRadius) || 0);
  ctx.roundRect(box.x, box.y, box.width, box.height, Math.min(box.height / 2, round));
  ctx.fill();
  ctx.fillStyle = style.color;
  // The size of the page, and then the scale: the font of a system spaces small letters wider.
  ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
  ctx.save();
  ctx.translate(box.x + box.width / 2, box.y + box.height / 2);
  ctx.scale(k, k);
  ctx.fillText(el.textContent.trim(), 0, 0);
  ctx.restore();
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

/** Draws every layer over `ctx`, whose canvas is a picture of what the layers cover on the page. */
export function drawLayers(ctx: Ctx) {
  for (const { root } of layers) {
    ctx.save();
    drawRoot(ctx, root);
    ctx.restore();
  }
}

function drawRoot(ctx: Ctx, root: HTMLElement) {
  const page = root.getBoundingClientRect();
  // In the frame of a film the layers are scaled (filmPage()): a box has its scale, a size in CSS has not.
  const k = page.width / Math.max(1, root.offsetWidth);
  const corner = CORNER * k;
  ctx.scale(ctx.canvas.width / page.width, ctx.canvas.height / page.height);
  ctx.translate(-page.x, -page.y);
  [ctx.textAlign, ctx.textBaseline] = ['center', 'middle'];
  for (const el of root.querySelectorAll('canvas, .halo, svg, .name, .result strong, .phase, .text, .credit')) {
    const box = el.getBoundingClientRect();
    if (box.width === 0) continue; // hidden
    if (el instanceof HTMLCanvasElement) {
      ctx.globalAlpha = Number(getComputedStyle(el).opacity);
      ctx.drawImage(el, box.x, box.y, box.width, box.height);
      ctx.globalAlpha = 1;
    } else if (el.classList.contains('credit'))
      // On the page it makes room for the controls. In a picture it lies in the corner.
      drawText(
        ctx,
        el,
        new DOMRect(page.right - corner - box.width, page.bottom - corner - box.height, box.width, box.height),
        k,
      );
    else if (el instanceof SVGSVGElement) drawSvg(ctx, el);
    else if (el.classList.contains('halo')) {
      const [x, y, r] = [box.x + box.width / 2, box.y + box.height / 2, box.width / 2];
      const halo = ctx.createRadialGradient(x, y, 0, x, y, r);
      for (const [share, color] of HALO) halo.addColorStop(share, color);
      ctx.globalAlpha = Number(getComputedStyle(el).opacity);
      ctx.fillStyle = halo;
      ctx.fillRect(box.x, box.y, box.width, box.height);
      ctx.globalAlpha = 1;
    } else drawText(ctx, el, box, k);
  }
}

/** The layers alone, as they are now; undefined in a scene without one. */
export function layersNow(width: number, height: number): OffscreenCanvas | undefined {
  const out = new OffscreenCanvas(width, height);
  const ctx = out.getContext('2d');
  if (layers.size === 0 || !ctx) return undefined;
  drawLayers(ctx);
  return out;
}

/**
 * The clock of a film for the CSS transitions of a layer, such as the 0.6 s in which a lamp goes on: each one stands
 * still and moves on by the time of the film, however long a picture takes.
 */
export class FilmClock {
  private readonly held = new Set<Animation>();
  private started = false;

  /** `ms` later in the film. A transition that came since the last picture starts with this one. */
  tick(ms: number) {
    for (const { root } of layers)
      for (const a of root.getAnimations({ subtree: true })) {
        const known = this.held.has(a);
        if (!known) {
          a.pause();
          this.held.add(a);
          // Those from before the film go on from where they are.
          if (this.started) a.currentTime = 0;
        }
        const at = Number(a.currentTime ?? 0) + (known ? ms : 0);
        if (at < Number(a.effect?.getComputedTiming().endTime ?? 0)) a.currentTime = at;
        else {
          a.finish();
          this.held.delete(a);
        }
      }
    this.started = true;
  }

  /** Gives the transitions back to the clock of the page. */
  end() {
    for (const a of this.held) if (a.playState === 'paused') a.play();
    this.held.clear();
  }
}

/** A saved picture with the layers over it. */
export async function withLayers(picture: Blob, over: OffscreenCanvas): Promise<Blob> {
  const under = await createImageBitmap(picture);
  const out = new OffscreenCanvas(under.width, under.height);
  const ctx = out.getContext('2d');
  if (!ctx) return picture;
  ctx.drawImage(under, 0, 0);
  ctx.drawImage(over, 0, 0, under.width, under.height);
  under.close();
  return out.convertToBlob({ type: 'image/png' });
}
