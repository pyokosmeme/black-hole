"""Browser verification checks for /license (license.html) and site footers.

Requires Python Playwright + Chromium.
Run: python tests/license-page-browser.py
"""
import json
import mimetypes
import subprocess
from pathlib import Path
from urllib.parse import unquote, urlparse
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SHOTS = ROOT / 'attached_files' / 'license'
SHOTS.mkdir(parents=True, exist_ok=True)
FONT_CACHE = {}
SIZES = [(320, 568), (390, 844), (568, 320), (768, 1024), (1366, 768)]


def serve(route):
    url = urlparse(route.request.url)
    if url.hostname in ['fonts.googleapis.com', 'fonts.gstatic.com']:
        if route.request.url not in FONT_CACHE:
            FONT_CACHE[route.request.url] = subprocess.check_output(
                ['curl.exe', '-k', '-sS', '--fail', route.request.url]
            )
        route.fulfill(
            body=FONT_CACHE[route.request.url],
            content_type='text/css' if url.hostname == 'fonts.googleapis.com' else 'font/ttf',
        )
        return
    if url.hostname != 'site.test':
        route.abort()
        return
    if url.path == '/api/transmissions':
        route.fulfill(body='{"posts":[],"archived":[]}', content_type='application/json')
        return
    rel = unquote(url.path).lstrip('/') or 'index.html'
    path = (ROOT / rel).resolve()
    if not path.suffix:
        path = path.with_suffix('.html')
    if not path.is_relative_to(ROOT) or not path.is_file():
        route.fulfill(status=404, body='Not found')
        return
    route.fulfill(
        body=path.read_bytes(),
        content_type=mimetypes.guess_type(path)[0] or 'application/octet-stream',
    )


def settle(page, ms=350):
    page.evaluate('() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))')
    page.wait_for_timeout(ms)


def attach_error_listeners(page, errors):
    page.on('pageerror', lambda err: errors.append(f'pageerror: {err}'))
    page.on(
        'console',
        lambda msg: errors.append(f'console.{msg.type}: {msg.text}')
        if msg.type == 'error' and 'WebGL unavailable' not in msg.text
        else None,
    )
    page.on(
        'response',
        lambda res: errors.append(f'http {res.status}: {res.url}')
        if res.status >= 400 and urlparse(res.url).hostname == 'site.test'
        else None,
    )


def run():
    menu = json.loads((ROOT / 'pagelayout.json').read_text(encoding='utf-8'))
    assert any(p.get('url') == '/license.html' for p in menu['pages']), 'pagelayout missing /license.html'

    with sync_playwright() as p:
        browser = p.chromium.launch(
            args=['--enable-webgl', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
        )

        # 1. Direct load in Dark mode + webfonts + shared-style inheritance + viewports + Light/BH switch
        ctx = browser.new_context(viewport={'width': 1366, 'height': 768}, ignore_https_errors=True)
        ctx.route('**/*', serve)
        page = ctx.new_page()
        errors = []
        attach_error_listeners(page, errors)
        page.add_init_script("if(!localStorage.getItem('acidburn-mode'))localStorage.setItem('acidburn-mode','dark')")
        page.goto('https://site.test/license')
        page.wait_for_function('window.AcidburnMode && document.querySelector("#nav-menu .nav-toggle")')
        page.wait_for_selector('#nav-menu a[href="/license.html"]', state='attached')
        page.evaluate(
            '''async()=>{
                await document.fonts.ready;
                await document.fonts.load('14px "Share Tech Mono"');
                await document.fonts.load('14px Orbitron');
                await document.fonts.load('14px "Space Mono"');
            }'''
        )
        loaded_fonts = page.evaluate(
            '''()=>[...document.fonts].filter(f=>f.status==='loaded').map(f=>f.family.replaceAll('"',''))'''
        )
        for family in ['Share Tech Mono', 'Orbitron', 'Space Mono']:
            assert family in loaded_fonts, f'missing webfont {family}: {loaded_fonts}'

        # Shared-style inheritance probe against css/acidburn.css
        inherited = page.evaluate(
            '''async()=>{
                const sheet=[...document.styleSheets].find(s=>s.href&&new URL(s.href).pathname==='/css/acidburn.css');
                if(!sheet) return false;
                const idx=sheet.cssRules.length;
                sheet.insertRule('.section-header h2 { color: rgb(12, 34, 56); }', idx);
                let ok=false;
                for(let i=0;i<20&&!ok;i++){
                    await new Promise(r=>setTimeout(r,50));
                    ok=getComputedStyle(document.querySelector('#summary-heading')).color==='rgb(12, 34, 56)';
                }
                sheet.deleteRule(idx);
                return ok;
            }'''
        )
        assert inherited, 'license page did not inherit .section-header h2 from css/acidburn.css'

        # Check viewports for overflow, header edges, touch targets, and readability
        for w, h in SIZES:
            page.set_viewport_size({'width': w, 'height': h})
            settle(page, 250)
            metrics = page.evaluate(
                '''()=>{
                    const sw=document.documentElement.scrollWidth;
                    const iw=window.innerWidth;
                    const toggle=document.querySelector('#nav-menu .nav-toggle').getBoundingClientRect();
                    const brand=document.querySelector('.header-brand').getBoundingClientRect();
                    const main=document.querySelector('#main').getBoundingClientRect();
                    const footer=document.querySelector('footer.footer').getBoundingClientRect();
                    return {sw,iw,toggle,brand,main,footer};
                }'''
            )
            assert metrics['sw'] <= metrics['iw'] + 1, f'overflow at {w}x{h}: {metrics}'
            assert metrics['toggle']['width'] >= 44 and metrics['toggle']['height'] >= 44, f'toggle size at {w}x{h}'
            assert metrics['brand']['left'] >= metrics['toggle']['right'] - 1, f'brand overlaps toggle at {w}x{h}'
            assert metrics['main']['left'] >= 0 and metrics['main']['right'] <= w + 1, f'main bounds at {w}x{h}'
            assert metrics['footer']['bottom'] > 0, f'footer missing at {w}x{h}'

        page.set_viewport_size({'width': 1366, 'height': 768})
        settle(page, 250)
        page.screenshot(path=str(SHOTS / 'license-dark-1366.png'))
        page.set_viewport_size({'width': 390, 'height': 844})
        settle(page, 250)
        page.screenshot(path=str(SHOTS / 'license-dark-390.png'))
        page.set_viewport_size({'width': 1366, 'height': 768})

        # Keyboard nav & Escape focus return + LICENSE link in menu
        toggle = page.locator('#nav-menu .nav-toggle')
        toggle.focus()
        page.keyboard.press('Enter')
        assert toggle.get_attribute('aria-expanded') == 'true'
        page.locator('#nav-menu a[href="/license.html"]').wait_for(state='visible')
        page.keyboard.press('Escape')
        assert toggle.get_attribute('aria-expanded') == 'false'
        assert page.evaluate('document.activeElement.classList.contains("nav-toggle")')

        # Light Cobalt mode + switch to BH mode + mode persistence across reload
        page.evaluate("AcidburnMode.setMode('light')")
        settle(page, 250)
        assert page.evaluate("getComputedStyle(document.querySelector('.author-card')).backgroundColor === 'rgb(248, 251, 255)'")
        assert page.evaluate("getComputedStyle(document.querySelector('#worldbuilding .license-prose li')).color === 'rgb(22, 35, 61)'")
        assert page.evaluate("getComputedStyle(document.querySelector('#worldbuilding .license-prose h3')).color === 'rgb(22, 66, 168)'")
        page.screenshot(path=str(SHOTS / 'license-light-1366.png'))
        page.locator('#worldbuilding').scroll_into_view_if_needed()
        settle(page, 150)
        page.screenshot(path=str(SHOTS / 'license-light-body-1366.png'))
        page.evaluate('window.scrollTo(0, 0)')

        page.evaluate("AcidburnMode.setMode('bh')")
        page.wait_for_function('document.body.classList.contains("space-mode")')
        settle(page, 400)
        assert page.locator('#space-bh-canvas').count() == 1
        assert page.evaluate("localStorage.getItem('acidburn-mode') === 'bh'")
        assert page.locator('#btn-low-motion').is_visible() and page.locator('#btn-hide-ui').is_visible()
        page.locator('#btn-hide-ui').click()
        settle(page, 150)
        assert page.evaluate('document.body.classList.contains("ui-hidden")') and page.locator('#btn-show-ui').is_visible()
        page.keyboard.press('Escape')
        settle(page, 150)
        assert not page.evaluate('document.body.classList.contains("ui-hidden")')
        page.screenshot(path=str(SHOTS / 'license-bh-1366.png'))

        # Reload persists BH mode cleanly
        page.reload()
        page.wait_for_function('document.body.classList.contains("space-mode")')
        settle(page, 300)
        assert page.locator('#space-bh-canvas').count() == 1
        assert 'SIGNAL_SEED //' in page.locator('footer.footer').inner_text()
        assert not errors, f'errors in dark/light/bh pass: {errors}'
        ctx.close()

        # 2. First-load BH mode + reduced motion
        ctx_bh = browser.new_context(
            viewport={'width': 1366, 'height': 768},
            reduced_motion='reduce',
            ignore_https_errors=True,
        )
        ctx_bh.route('**/*', serve)
        page_bh = ctx_bh.new_page()
        errors_bh = []
        attach_error_listeners(page_bh, errors_bh)
        page_bh.add_init_script("localStorage.setItem('acidburn-mode','bh')")
        page_bh.goto('https://site.test/license.html')
        page_bh.wait_for_function('window.AcidburnMode && document.body.getAttribute("data-low-motion") === "true"')
        assert page_bh.locator('#braille-well-canvas').count() == 1
        assert not errors_bh, f'errors in first-load BH reduced-motion pass: {errors_bh}'
        ctx_bh.close()

        # 3. Graceful WebGL failure in BH mode
        ctx_nowgl = browser.new_context(viewport={'width': 390, 'height': 844}, ignore_https_errors=True)
        ctx_nowgl.route('**/*', serve)
        page_nowgl = ctx_nowgl.new_page()
        errors_nowgl = []
        attach_error_listeners(page_nowgl, errors_nowgl)
        page_nowgl.add_init_script(
            '''localStorage.setItem('acidburn-mode','bh');
               const get=HTMLCanvasElement.prototype.getContext;
               HTMLCanvasElement.prototype.getContext=function(t,...a){return /webgl/i.test(t)?null:get.call(this,t,...a)};'''
        )
        page_nowgl.goto('https://site.test/license')
        page_nowgl.wait_for_function('document.body.classList.contains("no-webgl")')
        assert page_nowgl.locator('#braille-well-canvas').count() == 1
        assert page_nowgl.locator('#code-heading').is_visible()
        assert not errors_nowgl, f'errors in WebGL fallback pass: {errors_nowgl}'
        ctx_nowgl.close()

        # 4. Verify footer links on index, ams, futures, maps and navigate to /license
        for hub in ['index.html', 'ams.html', 'futures.html', 'maps.html']:
            ctx_hub = browser.new_context(viewport={'width': 1366, 'height': 768}, ignore_https_errors=True)
            ctx_hub.route('**/*', serve)
            page_hub = ctx_hub.new_page()
            errors_hub = []
            attach_error_listeners(page_hub, errors_hub)
            page_hub.add_init_script("localStorage.setItem('acidburn-mode','dark')")
            page_hub.goto(f'https://site.test/{hub}')
            page_hub.wait_for_selector('footer.footer a[href="/license"]')
            assert page_hub.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'), f'{hub} overflow'
            if hub == 'index.html':
                page_hub.locator('footer.footer').scroll_into_view_if_needed()
                settle(page_hub, 150)
                page_hub.screenshot(path=str(SHOTS / 'index-footer-1366.png'))
                page_hub.locator('footer.footer a[href="/license"]').click()
                page_hub.wait_for_url('**/license')
                page_hub.wait_for_selector('#license-title')
            assert not errors_hub, f'errors on {hub}: {errors_hub}'
            ctx_hub.close()

        browser.close()
    print('All /license and footer browser verification checks passed.')


if __name__ == '__main__':
    run()
