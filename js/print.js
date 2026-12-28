// "Save as PDF" button: uses the browser's own print screen.
(() => {
  const title = document.querySelector('.post-title');
  if (!title) return;
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'save-pdf';
  b.textContent = 'Save as PDF';
  b.style.cssText = 'display:block;margin:0 auto 1em;cursor:pointer';
  b.onclick = () => window.print();
  title.after(b);

  const css = document.createElement('style');
  css.textContent = `@media print {
    header:not(.post-header), footer, .save-pdf, #scaleSelect select, li > input[type=checkbox] { display: none !important; }
    img { max-height: 3in; display: block; margin: 0 auto; }
    li, tr { break-inside: avoid; }
    .timer { border: 0 !important; background: none !important; color: inherit !important; padding: 0 !important; }
  }`;
  document.head.append(css);
})();
