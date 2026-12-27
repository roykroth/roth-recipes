// Turns "20 minutes" etc. in recipe directions into live timers.
(() => {
  const NUM = String.raw`\d+\s+\d/\d|\d+/\d|\d+\s*[½¼¾]|\d+(?:\.\d+)?|[½¼¾]`;
  const RE = new RegExp(`(${NUM})(?:\\s*(?:-|–|to)\\s*(?:${NUM}))?[\\s-]*(hours?|hrs?|minutes?|mins?|seconds?|secs?)\\b`, 'gi');
  const FR = { '½': .5, '¼': .25, '¾': .75 };
  const value = s => s.replace(/([½¼¾])/, ' $1').trim().split(/\s+/).reduce((t, p) => {
    const [a, b] = p.split('/');
    return t + (FR[p] ?? (b ? a / b : +a));
  }, 0);
  const fmt = s => [s / 3600 | 0, (s / 60 | 0) % 60, s % 60]
    .filter((v, i) => i || v).map((v, i) => i ? String(v).padStart(2, '0') : v).join(':');

  let audio;
  function beep() {
    [0, .4, .8].forEach(d => {
      const o = audio.createOscillator();
      o.connect(audio.destination);
      o.frequency.value = 880;
      o.start(audio.currentTime + d);
      o.stop(audio.currentTime + d + .25);
    });
    navigator.vibrate?.([300, 100, 300]);
  }

  function button(label, seconds) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'timer';
    b.textContent = `⏱ ${label}`;
    let id;
    b.onclick = e => {
      e.stopPropagation(); // don't check off the step
      if (id) { // tap again to cancel or dismiss
        clearInterval(id); id = null;
        b.classList.remove('running', 'done');
        b.textContent = `⏱ ${label}`;
        return;
      }
      audio ||= new (window.AudioContext || window.webkitAudioContext)();
      audio.resume();
      navigator.wakeLock?.request('screen').catch(() => {});
      const end = Date.now() + seconds * 1000;
      const tick = () => {
        const left = Math.max(0, Math.ceil((end - Date.now()) / 1000));
        if (left) { b.textContent = `${fmt(left)} ✕`; return; }
        b.classList.add('done');
        b.textContent = `Done: ${label}`;
        beep();
      };
      b.classList.add('running');
      tick();
      id = setInterval(tick, 1000);
    };
    return b;
  }

  function enhance(li) {
    const walker = document.createTreeWalker(li, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    nodes.forEach(node => {
      const text = node.textContent, frag = document.createDocumentFragment();
      let last = 0;
      for (const m of text.matchAll(RE)) {
        const unit = m[2][0].toLowerCase();
        const secs = Math.round(value(m[1]) * (unit === 'h' ? 3600 : unit === 'm' ? 60 : 1));
        if (!secs) continue;
        frag.append(text.slice(last, m.index), button(m[0], secs));
        last = m.index + m[0].length;
      }
      if (last) { frag.append(text.slice(last)); node.replaceWith(frag); }
    });
  }

  document.querySelectorAll('[itemprop="instruction"], [itemprop="instructions"] li').forEach(enhance);

  const css = document.createElement('style');
  css.textContent = `.timer{font:inherit;font-variant-numeric:tabular-nums;border:1px solid #007fff;color:#007fff;background:none;border-radius:4px;padding:0 .4em;cursor:pointer}
.timer.running{background:#007fff;color:#fff}.timer.done{background:#c62828;border-color:#c62828}`;
  document.head.append(css);
})();
