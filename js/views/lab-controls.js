import { esc } from './ui.js';

export const button = (id, text) => `<button type="button" class="btn btn-small" data-act="${id}">${text}</button>`;
export const slider = (id, label, min, max, value) => `<label>${label}
  <input type="range" data-var="${id}" min="${min}" max="${max}" value="${value}">
  <output>${value}</output></label>`;
export const val = (el, id) => Number(el.querySelector('[data-var="'+id+'"]').value);
export const num = x => String(Math.round(x * 100) / 100);
export const plot = (label, content) => `<svg viewBox="0 0 320 192" role="img" aria-label="${esc(label)}">${content}</svg>`;
export const note = (x,y,text) => `<text x="${x}" y="${y}" fill="currentColor" text-anchor="middle" font-size="13">${esc(String(text))}</text>`;

// Each playback is local to the current panel. Closing or replacing it ends playback.
export function playback(el, count, draw, interval = 650) {
  const bar = el.querySelector('.lab-play');
  bar.innerHTML = button('prev','Back')+button('play','Play')+button('step','Step')+button('end','End');
  const [back, play, step, end] = bar.querySelectorAll('button');
  const status = el.querySelector('[role=status]');
  status.setAttribute('aria-live','polite');
  let i = 0, timer;
  function stop() {
    clearInterval(timer);
    timer = null;
    play.textContent = 'Play';
    if (play.isConnected) status.setAttribute('aria-live','polite');
  }
  function show(k) {
    i = Math.max(0,Math.min(count-1,k));
    if (i === count-1) stop();
    back.disabled = i === 0;
    step.disabled = end.disabled = i === count-1;
    draw(i);
  }
  back.onclick = () => { stop(); show(i-1); };
  step.onclick = () => { stop(); show(i+1); };
  end.onclick = () => { stop(); show(count-1); };
  play.onclick = () => {
    if (timer) return stop();
    if (i === count-1) show(0);
    play.textContent = 'Pause';
    // A fast motion simulation can update ten times per second. Announce manual steps and the final state.
    status.setAttribute('aria-live','off');
    timer = setInterval(() => {
      if (!bar.isConnected || !play.isConnected || !bar.closest('details')?.open) return stop();
      show(i+1);
    },interval);
  };
  show(0);
}
