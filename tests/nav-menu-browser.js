/* Browser regression fixture; served only by nav-menu-browser-server.mjs. */
window.navTest = {
  async run() {
    const pages = ['index.html', 'ams.html', 'futures.html', 'maps.html', 'yake.html', 'exu2374.html', 'exu2370.html', 'exu3d2385.html', 'index2.html', 'black-hole.html'];
    const sizes = [[320, 568], [390, 844], [568, 320], [768, 1024], [1366, 768]];
    const frame = document.createElement('iframe');
    frame.style.border = '0';
    document.body.append(frame);
    const assert = (ok, message) => { if (!ok) throw new Error(message); };
    const pause = () => new Promise(resolve => setTimeout(resolve, 350));
    const load = async path => {
      await new Promise(resolve => { frame.onload = resolve; frame.src = '/' + path; });
      await pause();
      return frame.contentWindow;
    };
    let checks = 0;
    for (const page of pages) {
      const win = await load(page);
      const doc = win.document;
      const toggle = doc.querySelector('.nav-toggle');
      assert(!doc.querySelector('.nav-home'), page + ' no standalone Home icon');
      assert(doc.querySelector('.nav-pages a')?.getAttribute('href') === '/', page + ' Home first in dropdown');
      assert(doc.querySelectorAll('.nav-dropdown a').length === 12, page + ' links');
      assert(!doc.querySelector('.nav-toggle-arrow'), page + ' no redundant triangle');
      // The title text is normally populated by the content engine.
      const title = doc.querySelector('.header-brand');
      if (title?.textContent.trim() === 'LOADING') title.textContent = 'EXOFICTION';
      for (const [width, height] of sizes) {
        frame.width = width; frame.height = height;
        for (const mode of ['dark', 'light', 'bh']) {
          if (win.AcidburnMode) win.AcidburnMode.setMode(mode);
          else { doc.body.classList.remove('dark-mode', 'light-mode', 'bh-mode'); doc.body.classList.add(mode + '-mode'); }
          if (toggle.getAttribute('aria-expanded') !== 'true') toggle.click();
          const maps = doc.querySelector('[data-has-children]');
          if (maps.getAttribute('aria-expanded') !== 'true') maps.click();
          await pause();
          const context = `${page} ${width}x${height} ${mode}`;
          const dropdown = doc.querySelector('.nav-dropdown');
          const r = dropdown.getBoundingClientRect();
          assert(win.getComputedStyle(dropdown).visibility === 'visible', context + ' visible');
          assert(r.left >= 0 && r.right <= width + 1 && r.top >= 0 && r.bottom <= height + 1, context + ' dropdown fits ' + JSON.stringify(r));
          for (const control of [toggle]) {
            const b = control.getBoundingClientRect();
            assert(b.width >= 44 && b.height >= 44, context + ' touch target');
            assert(control.contains(doc.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2)), context + ' control covered');
          }
          if (win.AcidburnMode) {
            const header = doc.querySelector('.header-bar').getBoundingClientRect();
            assert(toggle.getBoundingClientRect().left < header.left + 20, context + ' Menu at left edge');
            const heading = doc.querySelector('.header-content-wrapper').getBoundingClientRect();
            assert(heading.left >= toggle.getBoundingClientRect().right - 1 && heading.right <= header.right + 1, context + ' title clears Menu inside header');
            if (width > 768) assert(r.left >= header.left && r.left <= toggle.getBoundingClientRect().left + 12, context + ' dropdown anchored left');
            assert(doc.querySelectorAll('.nav-dropdown [data-display-mode]').length === 0 && !doc.querySelector('#main-mode-toggle'), context + ' no light/dark/bh in menu');
            assert(!doc.querySelector('#btn-reader') && !doc.querySelector('#btn-tuning'), context + ' no Reader or Tune button');
            const themeBtn = doc.querySelector('#btn-theme, #btn-header-theme');
            assert(themeBtn && doc.querySelector('#btn-low-motion, #btn-header-bh'), context + ' header mode buttons present');
            assert(win.getComputedStyle(themeBtn).fontFamily.length > 0, context + ' header button font loaded');
          }
          assert(doc.documentElement.scrollWidth <= width, context + ' document overflow');
          checks++;
        }
      }
      doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      assert(toggle.getAttribute('aria-expanded') === 'false' && doc.activeElement === toggle, page + ' Escape focus');
      toggle.click();
      doc.body.click();
      assert(toggle.getAttribute('aria-expanded') === 'false', page + ' outside click');
      // Prove layout still inherits the shared stylesheet in the browser only.
      const sheet = [...doc.styleSheets].find(s => s.href?.includes('/css/acidburn.css'));
      if (sheet) {
        const index = sheet.cssRules.length;
        sheet.insertRule('#nav-menu { gap: 13px; }', index);
        assert(win.getComputedStyle(doc.querySelector('#nav-menu')).gap === '13px', page + ' shared inheritance');
        sheet.deleteRule(index);
      }
    }
    for (const scenario of ['html', '404', 'empty', 'invalid', 'pending']) {
      const win = await load('maps.html?config=' + scenario);
      assert(win.document.querySelectorAll('.nav-dropdown a').length === 6, scenario + ' fallback links');
      assert(win.document.querySelector('.nav-pages a').getAttribute('href') === '/', scenario + ' fallback Home');
      assert(win.document.querySelectorAll('.nav-dropdown [data-display-mode]').length === 0 && win.document.querySelector('#btn-theme'), scenario + ' header theme survives config failure');
    }
    for (const query of ['config=delayed', 'navFirst']) {
      const win = await load('maps.html?' + query);
      await new Promise(resolve => setTimeout(resolve, 700));
      assert(win.document.querySelectorAll('.nav-dropdown [data-display-mode]').length === 0 && win.document.querySelector('#btn-theme'), query + ' controls survive script ordering/config refresh');
      assert(win.AcidburnMode.getMode() === 'dark', query + ' starts dark');
      win.document.querySelector('#btn-theme').click();
      assert(win.AcidburnMode.getMode() === 'light' && win.document.body.getAttribute('data-theme') === 'light', query + ' preserved light theme listener');
      win.document.querySelector('#btn-low-motion').click();
      assert(win.AcidburnMode.getMode() === 'bh' && win.document.body.getAttribute('data-theme') === 'space-light', query + ' preserved orbit motion listener');
    }
    const reading = await load('index.html');
    reading.AcidburnMode.setMode('dark');
    reading.AcidburnMode.setMode('bh');
    reading.document.querySelector('#post-view').classList.add('active');
    await pause();
    assert(reading.getComputedStyle(reading.document.querySelector('#btn-low-motion')).display !== 'none', 'Low motion remains visible in reading view');
    assert(reading.document.body.classList.contains('space-mode'), 'Orbit BH stays active in reading view by default');
    reading.document.querySelector('#btn-theme').click();
    assert(reading.AcidburnMode.getMode() === 'bh' && reading.document.body.getAttribute('data-theme') === 'space-light', 'reading choice toggles light Orbit BH');
    reading.document.querySelector('#post-view').classList.remove('active');
    await pause();
    assert(reading.getComputedStyle(reading.document.querySelector('#btn-low-motion')).display !== 'none' && reading.AcidburnMode.getMode() === 'bh', 'BH maintained after reading');
    frame.remove();
    return { passed: checks, pages: pages.length, sizes, modes: ['dark', 'light', 'bh'], fallbackScenarios: 5 };
  }
};
