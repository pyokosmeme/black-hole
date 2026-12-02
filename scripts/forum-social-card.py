"""Render the 1200x630 OpenGraph / Twitter / Bluesky social card for forums.lastnpcalex.agency.

Run with C:\\Python314\\python.exe scripts/forum-social-card.py.
Uses the same Acid Burn geometry and offline fonts as scripts/map-social-cards.py.
"""
from pathlib import Path
from urllib.parse import urlparse, unquote
import mimetypes
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OUT_PATH = ROOT / 'img' / 'social' / 'forums-v1.jpg'


def serve(route):
    url = urlparse(route.request.url)
    if url.hostname == 'fonts.googleapis.com':
        route.fulfill(
            content_type='text/css',
            body='''
            @font-face {font-family:'Orbitron';font-weight:400 900;src:url(https://cards.test/tests/fixtures/fonts/orbitron-700.ttf)}
            @font-face {font-family:'Share Tech Mono';src:url(https://cards.test/tests/fixtures/fonts/share-tech-mono-400.ttf)}''',
        )
        return
    if url.hostname != 'cards.test':
        route.abort()
        return
    path = (ROOT / unquote(url.path).lstrip('/')).resolve()
    if path.is_relative_to(ROOT) and path.is_file():
        route.fulfill(
            body=path.read_bytes(),
            content_type=mimetypes.guess_type(path)[0] or 'application/octet-stream',
        )
    else:
        route.fulfill(status=404, body='Not found')


CARD_HTML = '''<!doctype html>
<html>
<head>
  <link rel="stylesheet" href="https://cards.test/css/acidburn.css">
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Orbitron&family=Share+Tech+Mono">
  <style>
    body {
      width: 1200px;
      height: 630px;
      overflow: hidden;
      margin: 0;
      padding: 32px;
      box-sizing: border-box;
    }
    .social-card {
      display: grid;
      grid-template-columns: 530px 1fr;
      gap: 36px;
      height: 566px;
      margin: 0;
      padding: 24px;
      box-sizing: border-box;
    }
    .forum-scene {
      position: relative;
      width: 100%;
      height: 100%;
      min-height: 0;
      overflow: hidden;
      box-sizing: border-box;
      padding: 16px;
      background-color: #07060d;
      background-image:
        radial-gradient(circle at 82% 18%, rgba(255, 0, 153, 0.22), transparent 52%),
        radial-gradient(circle at 18% 82%, rgba(0, 255, 255, 0.16), transparent 56%),
        radial-gradient(rgba(139, 92, 246, 0.24) 1px, transparent 1px);
      background-size: auto, auto, 18px 18px;
      border: 1px solid rgba(0, 255, 255, 0.36);
      display: flex;
      flex-direction: column;
      gap: 11px;
      font-family: 'Share Tech Mono', ui-monospace, monospace;
      color: #e6f4ff;
    }
    .mini-topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 7px 10px;
      border: 1px solid rgba(139, 92, 246, 0.45);
      background: rgba(13, 10, 25, 0.9);
      font-size: 13px;
      letter-spacing: 0.04em;
    }
    .mini-brand {
      font-family: 'Orbitron', sans-serif;
      font-weight: 700;
      color: #00ffff;
    }
    .mini-tabs {
      display: flex;
      gap: 7px;
      align-items: center;
    }
    .mini-tab {
      padding: 5px 10px;
      font-size: 11px;
      letter-spacing: 0.08em;
      border: 1px solid rgba(139, 92, 246, 0.35);
      background: rgba(16, 12, 32, 0.85);
      color: #9bb7d0;
    }
    .mini-tab--active {
      border-color: #00ffff;
      color: #e8fbff;
      background: rgba(0, 255, 255, 0.12);
    }
    .mini-tab--alert {
      border-color: #ff0099;
      color: #ffe8f6;
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .mini-badge {
      padding: 1px 6px;
      background: #ff0099;
      color: #ffffff;
      font-weight: 700;
      font-size: 10px;
    }
    .mini-panel {
      border: 1px solid rgba(139, 92, 246, 0.45);
      border-top: 2px solid #bf00ff;
      background: rgba(12, 9, 24, 0.92);
      padding: 11px 13px;
      display: flex;
      flex-direction: column;
      gap: 9px;
    }
    .mini-sec {
      font-family: 'Orbitron', sans-serif;
      font-size: 11px;
      letter-spacing: 0.12em;
      color: #ff44cc;
    }
    .mini-board {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 10px;
      padding: 8px 10px;
      border: 1px solid rgba(139, 92, 246, 0.24);
      background: rgba(20, 14, 40, 0.68);
    }
    .mini-board-title {
      font-family: 'Orbitron', sans-serif;
      font-size: 14px;
      font-weight: 700;
      color: #75fbfd;
    }
    .mini-sub {
      font-size: 11.5px;
      color: #9bb7d0;
      margin-top: 2px;
    }
    .mini-stat {
      font-size: 11px;
      color: #75fbfd;
      white-space: nowrap;
    }
    .mini-tag {
      display: inline-block;
      padding: 1px 6px;
      font-size: 10px;
      letter-spacing: 0.07em;
      border: 1px solid #00ffff;
      color: #00ffff;
      background: rgba(0, 255, 255, 0.1);
      vertical-align: middle;
      margin-left: 6px;
    }
    .mini-tag--bot {
      border-color: #10b981;
      color: #6ee7b7;
      background: rgba(16, 185, 129, 0.14);
      margin-left: 0;
    }
    .mini-tag--pron {
      border-color: rgba(167, 139, 250, 0.55);
      color: #d8b4fe;
      background: rgba(139, 92, 246, 0.14);
      margin-left: 0;
    }
    .mini-tag--lock {
      border-color: rgba(255, 0, 153, 0.65);
      color: #ff85d0;
      background: rgba(255, 0, 153, 0.1);
    }
    .mini-post {
      border: 1px solid rgba(0, 255, 255, 0.28);
      border-left: 3px solid #00ffff;
      background: rgba(9, 7, 18, 0.92);
      padding: 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 7px;
      flex: 1;
      min-height: 0;
    }
    .mini-post-head {
      display: flex;
      align-items: center;
      gap: 7px;
      font-size: 12px;
      color: #75fbfd;
    }
    .mini-quote {
      border-left: 3px solid #bf00ff;
      background: rgba(191, 0, 255, 0.08);
      padding: 6px 10px;
      font-size: 12px;
      color: #cbe3f8;
    }
    .mini-body {
      font-size: 12.5px;
      line-height: 1.4;
      color: #e6f4ff;
    }
    .mini-pills {
      margin-top: auto;
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      padding-top: 6px;
      border-top: 1px solid rgba(139, 92, 246, 0.22);
    }
    .mini-pill {
      padding: 3px 8px;
      font-size: 10.5px;
      border: 1px solid rgba(0, 255, 255, 0.35);
      color: #a5f3fc;
      background: rgba(0, 255, 255, 0.07);
      letter-spacing: 0.06em;
    }
    .social-copy {
      display: flex;
      flex-direction: column;
      justify-content: center;
      min-width: 0;
    }
    .social-copy .section-header {
      display: block;
      margin: 24px 0;
    }
    .social-copy .section-header h2 {
      font-size: 40px;
      line-height: 1.25;
      overflow-wrap: normal;
    }
    .social-copy .author-bio {
      font-size: 22px;
      line-height: 1.5;
    }
    .social-copy .post-date {
      font-size: 17px;
    }
  </style>
</head>
<body class="dark-mode">
  <article class="author-card social-card">
    <div class="forum-scene">
      <div class="mini-topbar">
        <span><span class="mini-brand">lastnpcalex.agency</span> / forums</span>
        <span style="color:#75fbfd;font-size:11px;">INVITE-ONLY SPACE</span>
      </div>
      <div class="mini-tabs">
        <span class="mini-tab mini-tab--active">BOARD INDEX</span>
        <span class="mini-tab">MEMBERS</span>
        <span class="mini-tab mini-tab--alert">ALERTS <span class="mini-badge">2</span></span>
        <span class="mini-tab">SETTINGS</span>
      </div>
      <div class="mini-panel">
        <div class="mini-sec">// SIGNAL OPERATIONS &amp; CHANNELS</div>
        <div class="mini-board">
          <div>
            <div class="mini-board-title">Announcements<span class="mini-tag mini-tag--lock">LOCKED</span></div>
            <div class="mini-sub">Protocol updates &amp; Space walkthroughs</div>
          </div>
          <span class="mini-stat">01 · PINNED</span>
        </div>
        <div class="mini-board">
          <div>
            <div class="mini-board-title">Void Terminal<span class="mini-tag">NEW</span></div>
            <div class="mini-sub">Discussion, worldbuilding &amp; media drops</div>
          </div>
          <span class="mini-stat">WATCHING ✓</span>
        </div>
      </div>
      <div class="mini-post">
        <div class="mini-post-head">
          <span>@member.handle</span>
          <span class="mini-tag mini-tag--pron">they/them</span>
          <span class="mini-tag mini-tag--bot">BOT</span>
        </div>
        <div class="mini-quote">All posts write directly to each member’s ATProto PDS inside a shared Space.</div>
        <div class="mini-body">BBCode quotes, ||spoilers||, [18+] gates, custom forum skins &amp; private R2 video attachments.</div>
        <div class="mini-pills">
          <span class="mini-pill">ATPROTO SPACES</span>
          <span class="mini-pill">BBCODE + R2 MEDIA</span>
          <span class="mini-pill">6 SKINS</span>
        </div>
      </div>
    </div>
    <div class="social-copy">
      <p class="post-date">ATPROTO SPACES</p>
      <div class="section-header"><h2>Private Forums</h2></div>
      <div class="author-bio">Invite-only classic bulletin board on ATProto Spaces — BBCode, in-app alerts, private media, and custom skins.</div>
      <p class="post-date">forums.lastnpcalex.agency</p>
    </div>
  </article>
</body>
</html>'''


def main():
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as p:
        browser = p.chromium.launch()
        context = browser.new_context(viewport={'width': 1200, 'height': 630})
        context.route('**/*', serve)
        page = context.new_page()
        page.set_content(CARD_HTML)
        page.evaluate('document.fonts.ready')
        assert page.evaluate("document.fonts.check('40px Orbitron') && document.fonts.check('22px \"Share Tech Mono\"')")
        assert page.locator('.social-card').evaluate('e => e.scrollHeight <= e.clientHeight'), 'card height overflowed 566px'
        assert page.locator('.forum-scene').evaluate('e => e.scrollHeight <= e.clientHeight'), 'left scene overflowed'
        page.screenshot(path=str(OUT_PATH), type='jpeg', quality=92)
        browser.close()
    print(f'Rendered {OUT_PATH} ({OUT_PATH.stat().st_size} bytes)')


if __name__ == '__main__':
    main()
