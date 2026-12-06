// What is on the live screen, with soft transitions. Used by the operator preview and the output window.
import { drawSlide } from './renderer.js';

const FADE = 0.35; // seconds

export class SlideView {
  constructor() {
    this.state = null; // { slide, nextLine, clear, black, style, bg }
    this.prev = null;
    this.changedAt = -1e9;
    this.blackLevel = 0;
    this.clearLevel = 0;
    this.last = performance.now() / 1000;
  }

  setState(state) {
    const key = (s) => JSON.stringify(s?.slide?.lines || null);
    if (this.state && key(this.state) !== key(state)) {
      this.prev = this.state.slide;
      this.changedAt = performance.now() / 1000;
    }
    this.state = state;
  }

  draw(ctx, W, H, media = null) {
    const now = performance.now() / 1000;
    const dt = Math.min(0.1, now - this.last);
    this.last = now;
    const s = this.state;
    if (!s) {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, W, H);
      return;
    }
    const step = dt / FADE;
    this.blackLevel = s.black ? Math.min(1, this.blackLevel + step) : Math.max(0, this.blackLevel - step);
    this.clearLevel = s.clear ? Math.min(1, this.clearLevel + step) : Math.max(0, this.clearLevel - step);
    const mix = Math.min(1, (now - this.changedAt) / FADE);
    // Clearing fades the text out instead of cutting it.
    const showing = this.clearLevel < 1;
    drawSlide(ctx, W, H, {
      bgTime: now,
      bg: { ...s.bg, media: media || null },
      style: s.style,
      slide: showing ? s.slide : null,
      prev: showing && mix < 1 ? this.prev : null,
      mix: mix * (1 - this.clearLevel),
      nextLine: showing ? s.nextLine : '',
      black: this.blackLevel,
    });
  }
}
