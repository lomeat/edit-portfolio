export const audioDebugEnabled = new URLSearchParams(location.search).has('audio-debug');

const entries: string[] = [];
let lastSwitch = -Infinity;

export function audioTrace(label: string, detail = '') {
  if (!audioDebugEnabled) return;
  const now = performance.now();
  if (label === 'activate') lastSwitch = now;
  entries.push(`${Math.round(now)} ${label} ${detail}`.trimEnd());
  if (entries.length > 45) entries.shift();
}

export function mountAudioDebug() {
  if (!audioDebugEnabled) return;
  let previousFrame = performance.now();
  function frame(now: number) {
    const gap = now - previousFrame;
    if (!document.hidden && gap > 55 && now - lastSwitch < 1500) audioTrace('animation-gap', `${Math.round(gap)}ms`);
    previousFrame = now;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  const panel = document.createElement('aside');
  panel.style.cssText = 'position:fixed;inset:max(8px,env(safe-area-inset-top)) 8px auto;z-index:10;pointer-events:none';
  const show = document.createElement('button');
  show.textContent = 'Показать журнал';
  show.style.pointerEvents = 'auto';
  const output = document.createElement('textarea');
  output.hidden = true;
  output.readOnly = true;
  output.setAttribute('aria-label', 'Журнал воспроизведения');
  output.style.cssText = 'display:block;width:100%;height:55vh;font:12px monospace;pointer-events:auto';
  output.style.display = 'none';
  show.onclick = () => {
    output.value = entries.join('\n');
    output.hidden = !output.hidden;
    output.style.display = output.hidden ? 'none' : 'block';
    show.textContent = output.hidden ? 'Показать журнал' : 'Скрыть журнал';
    if (!output.hidden) output.select();
  };
  panel.append(show, output);
  document.body.append(panel);
}
