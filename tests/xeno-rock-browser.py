import os
import socket
import subprocess
import sys
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
SHOT_DIR = Path(
    r"C:\Users\exast\.gemini\antigravity-cli\brain\fdc5fbff-0af6-48f9-b9b2-ef0a044dc3f0\scratch"
)
SHOT_DIR.mkdir(parents=True, exist_ok=True)

VIEWPORTS = [
    ("desktop_1366", 1366, 768),
    ("desktop_1920", 1920, 1080),
    ("phone_portrait_320", 320, 568),
    ("phone_portrait_390", 390, 844),
    ("phone_landscape_568", 568, 320),
    ("tablet_768", 768, 1024),
]


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def check_geometry(page, label):
    result = page.evaluate(
        """(label) => {
        const errors = [];
        const docEl = document.documentElement;
        if (docEl.scrollWidth > docEl.clientWidth + 2) {
            errors.push(`${label}: horizontal overflow scrollWidth=${docEl.scrollWidth} clientWidth=${docEl.clientWidth}`);
        }
        const vp = document.getElementById('stage');
        if (!vp) return [`${label}: missing #stage`];
        const vpr = vp.getBoundingClientRect();

        // Check window toolbar buttons >= 44x44 and hit-testable
        document.querySelectorAll('.map-window > .window-toolbar .window-actions .acidburn-button').forEach((btn) => {
            const r = btn.getBoundingClientRect();
            if (r.width < 44 || r.height < 44) {
                errors.push(`${label}: toolbar btn too small ${Math.round(r.width)}x${Math.round(r.height)}`);
            }
            const cx = r.left + r.width / 2;
            const cy = r.top + r.height / 2;
            const hit = document.elementFromPoint(cx, cy);
            if (!hit || (hit !== btn && !btn.contains(hit))) {
                errors.push(`${label}: toolbar btn obscured at (${Math.round(cx)},${Math.round(cy)})`);
            }
        });

        // Collect visible HUD controls & HUD boxes
        const hudControls = [];
        const hudBoxes = [];
        document.querySelectorAll('.map-hud').forEach((hud) => {
            const st = getComputedStyle(hud);
            if (st.display === 'none' || st.visibility === 'hidden' || st.opacity === '0') return;
            const hr = hud.getBoundingClientRect();
            if (hr.width === 0 || hr.height === 0) return;
            hudBoxes.push({ cls: hud.className, r: hr });
            if (hr.left < vpr.left - 2 || hr.right > vpr.right + 2 || hr.top < vpr.top - 2 || hr.bottom > vpr.bottom + 2) {
                errors.push(`${label}: HUD box ${hud.className} overflows stage`);
            }
            hud.querySelectorAll('button, select, a').forEach((ctrl) => {
                const cst = getComputedStyle(ctrl);
                if (cst.display === 'none' || cst.visibility === 'hidden' || ctrl.closest('[hidden]')) return;
                const cr = ctrl.getBoundingClientRect();
                if (cr.width < 39.5 || cr.height < 39.5) {
                    errors.push(`${label}: HUD control "${ctrl.textContent.trim()}" too small ${Math.round(cr.width)}x${Math.round(cr.height)}`);
                }
                const cx = cr.left + cr.width / 2;
                const cy = cr.top + cr.height / 2;
                const hit = document.elementFromPoint(cx, cy);
                if (!hit || (hit !== ctrl && !ctrl.contains(hit))) {
                    errors.push(`${label}: HUD control "${ctrl.textContent.trim()}" not hit-testable`);
                }
                hudControls.push({ name: ctrl.textContent.trim(), r: cr });
            });
        });

        // Pairwise HUD box overlap
        for (let i = 0; i < hudBoxes.length; i++) {
            for (let j = i + 1; j < hudBoxes.length; j++) {
                const a = hudBoxes[i].r;
                const b = hudBoxes[j].r;
                const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left);
                const oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
                if (ox > 4 && oy > 4) {
                    errors.push(`${label}: HUD boxes overlap (${hudBoxes[i].cls} vs ${hudBoxes[j].cls})`);
                }
            }
        }

        // Open pane geometry
        document.querySelectorAll('[data-map-pane]:not([hidden])').forEach((pane) => {
            const pr = pane.getBoundingClientRect();
            if (pr.left < vpr.left - 2 || pr.right > vpr.right + 2 || pr.top < vpr.top - 2 || pr.bottom > vpr.bottom + 2) {
                errors.push(`${label}: open pane overflows stage (${Math.round(pr.left)},${Math.round(pr.top)},${Math.round(pr.right)},${Math.round(pr.bottom)} vs ${Math.round(vpr.left)},${Math.round(vpr.top)},${Math.round(vpr.right)},${Math.round(vpr.bottom)})`);
            }
            const closeBtn = pane.querySelector('[data-pane-close]');
            if (closeBtn) {
                const cr = closeBtn.getBoundingClientRect();
                const hit = document.elementFromPoint(cr.left + cr.width / 2, cr.top + cr.height / 2);
                if (!hit || (hit !== closeBtn && !closeBtn.contains(hit))) {
                    errors.push(`${label}: pane close btn not hit-testable`);
                }
            }
            hudControls.forEach((hc) => {
                const ox = Math.min(pr.right, hc.r.right) - Math.max(pr.left, hc.r.left);
                const oy = Math.min(pr.bottom, hc.r.bottom) - Math.max(pr.top, hc.r.top);
                if (ox > 4 && oy > 4) {
                    errors.push(`${label}: open pane overlaps HUD control "${hc.name}"`);
                }
            });
        });

        return errors;
    }""",
        label,
    )
    return result


def main():
    port = free_port()
    srv = subprocess.Popen(
        [sys.executable, "-m", "http.server", str(port), "--bind", "127.0.0.1"],
        cwd=str(ROOT),
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    base_url = f"http://127.0.0.1:{port}"
    all_errors = []

    try:
        time.sleep(0.8)
        with sync_playwright() as p:
            browser = p.chromium.launch(
                args=[
                    "--use-gl=angle",
                    "--use-angle=swiftshader",
                    "--enable-webgl",
                    "--ignore-gpu-blocklist",
                ]
            )
            page_errors = []
            console_errors = []

            context = browser.new_context(viewport={"width": 1366, "height": 768})
            page = context.new_page()
            page.on("pageerror", lambda err: page_errors.append(str(err)))
            page.on(
                "console",
                lambda msg: console_errors.append(msg.text)
                if msg.type == "error"
                else None,
            )
            page.on(
                "response",
                lambda resp: console_errors.append(f"HTTP {resp.status}: {resp.url}")
                if resp.status >= 400
                else None,
            )

            # Route /maps -> /maps.html and Worker /api/* stubs for static http.server
            def handle_routes(route):
                url = route.request.url
                if url.rstrip("/") == f"{base_url}/maps":
                    route.fulfill(
                        status=302, headers={"Location": f"{base_url}/maps.html"}
                    )
                elif "/api/transmissions" in url:
                    route.fulfill(
                        status=200,
                        content_type="application/json",
                        body='{"ok":true,"transmissions":[]}',
                    )
                else:
                    route.continue_()

            page.route("**/*", handle_routes)

            print("1) Loading /xeno-rock.html...")
            page.add_init_script("""
                window.__brailleFrames = [];
                document.addEventListener('DOMContentLoaded', () => {
                    const el = document.getElementById('xr-braille');
                    if (!el) return;
                    window.__brailleFrames.push(el.textContent);
                    const mo = new MutationObserver(() => {
                        window.__brailleFrames.push(el.textContent);
                    });
                    mo.observe(el, { characterData: true, childList: true, subtree: true });
                });
            """)
            page.goto(f"{base_url}/xeno-rock.html", wait_until="networkidle")
            page.wait_for_function(
                "() => window.XenoRockDebug && window.XenoRockDebug.getStats().code",
                timeout=15000,
            )
            page.wait_for_timeout(800)

            unique_braille = page.evaluate("() => Array.from(new Set(window.__brailleFrames || []))")
            print("Braille frames seen:", unique_braille)
            assert len(unique_braille) >= 3, f"Braille loader did not cycle frames during boot: {unique_braille}"

            loader_hidden = page.evaluate(
                "() => { const el = document.getElementById('xr-loader'); return !el || el.hidden || el.classList.contains('is-hidden'); }"
            )
            assert loader_hidden, "Braille loader #xr-loader did not hide after first render"
            loader_z = page.evaluate("""() => {
                const l = document.getElementById('xr-loader');
                const p = document.getElementById('pane-creator');
                return { loaderZ: Number(getComputedStyle(l).zIndex || 0), paneZ: Number(getComputedStyle(p).zIndex || 0) };
            }""")
            assert loader_z["loaderZ"] > loader_z["paneZ"], f"Loader z-index must exceed pane z-index to avoid clipping: {loader_z}"
            assert page.locator("#btn-scan-toggle").count() == 0, "SCAN tab button should be removed"
            assert page.locator("#pane-arena").count() == 0, "Scanner drawer #pane-arena should be removed"
            assert page.locator("#chk-classic").count() == 0, "Classic toggle #chk-classic should be removed"

            # Webfonts & CSS inheritance probe
            font_info = page.evaluate(
                """async () => {
                await document.fonts.ready;
                const h2 = document.querySelector('.section-header h2');
                const cs = getComputedStyle(h2);
                return {
                    orbitronLoaded: Array.from(document.fonts).some(f => f.family.replace(/["']/g, '') === 'Orbitron' && f.status === 'loaded'),
                    shareTechLoaded: Array.from(document.fonts).some(f => f.family.replace(/["']/g, '') === 'Share Tech Mono' && f.status === 'loaded'),
                    h2Font: cs.fontFamily,
                    h2Color: cs.color,
                    canvasCount: document.querySelectorAll('#stage canvas').length,
                    errHidden: document.getElementById('err').hidden
                };
            }"""
            )
            print("Font/Style probe:", font_info)
            assert font_info["orbitronLoaded"], "Orbitron font did not load"
            assert font_info["shareTechLoaded"], "Share Tech Mono font did not load"
            assert "Orbitron" in font_info["h2Font"], f"Unexpected h2 font: {font_info['h2Font']}"
            assert font_info["canvasCount"] == 1, f"Expected 1 canvas in #stage, got {font_info['canvasCount']}"
            assert font_info["errHidden"], "WebGL fallback banner unexpectedly visible"

            # Check tank stats & initial Studio ('creator') state
            init_stats = page.evaluate("() => window.XenoRockDebug.getStats()")
            print("Initial stats:", init_stats)
            assert init_stats["playmode"] == "creator", f"Expected creator startup mode, got {init_stats['playmode']}"
            assert init_stats["tankRadius"] == 160, f"Expected 160m tank radius, got {init_stats['tankRadius']}"
            assert init_stats["jelliesCount"] >= 500, f"Expected >=500 sulfur jellies, got {init_stats['jelliesCount']}"
            assert init_stats["fieldLoopsCount"] >= 280, f"Expected full 7x4 B-field loops, got {init_stats['fieldLoopsCount']}"
            assert init_stats["portholesCount"] == 12, f"Expected 12 portholes, got {init_stats['portholesCount']}"
            assert init_stats["studioScaleVisible"] is True, "3D Studio length scale should be visible in creator mode"
            assert init_stats["axisLengthM"] > 0.5 and init_stats["totalDiameterM"] > 0.3, f"Invalid Studio dimensions: {init_stats}"
            hud_scale_txt = page.locator("#hud-scale").text_content() or ""
            assert "AXIAL" in hud_scale_txt and "DIA" in hud_scale_txt, f"Unexpected #hud-scale text: {hud_scale_txt}"

            # Ensure xenolithodes loads cleanly framed inside clear unoccluded Studio viewport (not cropped or behind #pane-creator)
            init_bounds = page.evaluate("() => window.XenoRockDebug.getStudioScreenBounds()")
            assert init_bounds is not None, "Missing initial Studio screen bounds"
            assert (
                init_bounds["minX"] >= init_bounds["clear"]["left"] - 10
                and init_bounds["maxX"] <= init_bounds["clear"]["right"] + 10
                and init_bounds["minY"] >= init_bounds["clear"]["top"] - 10
                and init_bounds["maxY"] <= init_bounds["clear"]["bottom"] + 10
            ), f"Specimen not cleanly framed inside Studio clear region on load: {init_bounds}"

            # Screenshot Studio (Morph), Tripod Cutaway, IR, MAG, Hunt, Attack
            creator_shot = SHOT_DIR / "xeno-creator.png"
            hunt_shot = SHOT_DIR / "xeno-hunt.png"
            ir_shot = SHOT_DIR / "xeno-ir.png"
            mag_shot = SHOT_DIR / "xeno-mag.png"
            atk_shot = SHOT_DIR / "xeno-attack.png"
            cut_shot = SHOT_DIR / "xeno-cutaway.png"

            page.screenshot(path=str(creator_shot))

            # Verify Studio top-bar ATTACK preview button (#btn-attack-studio)
            page.click("#btn-attack-studio")
            page.wait_for_timeout(140)
            assert page.evaluate("() => window.XenoRockDebug.isAttacking()") is True, "#btn-attack-studio did not start attack animation"

            # Morph & Cutaway & New character inside Studio (also verify user zoom persists across Studio button clicks)
            assert not page.locator("#pane-creator").is_hidden(), "#pane-creator should open by default in Studio"
            before_stats = init_stats
            st_rect = page.locator("#stage canvas").bounding_box()
            zoom_before = page.evaluate("() => window.XenoRockDebug.getStats().studioZoomDist")
            page.mouse.move(
                st_rect["x"] + init_bounds["clear"]["left"] + init_bounds["clear"]["width"] * 0.5,
                st_rect["y"] + init_bounds["clear"]["top"] + init_bounds["clear"]["height"] * 0.5,
            )
            page.mouse.wheel(0, -650)
            page.wait_for_timeout(260)
            zoom_after_wheel = page.evaluate("() => window.XenoRockDebug.getStats().studioZoomDist")
            assert zoom_after_wheel < zoom_before - 1.2, (
                f"Studio mouse wheel zoom-in did not persist ({zoom_before:.2f} -> {zoom_after_wheel:.2f})"
            )
            page.click('[data-arch="tripod"]')
            page.wait_for_timeout(200)
            zoom_after_arch = page.evaluate("() => window.XenoRockDebug.getStats().studioZoomDist")
            assert abs(zoom_after_arch - zoom_after_wheel) < 0.25, (
                f"Clicking PLAN button reset Studio zoom ({zoom_after_wheel:.2f} -> {zoom_after_arch:.2f})"
            )
            page.click("#chk-cutaway")
            page.locator("#rng-orn").fill("88")
            page.locator("#rng-orn").dispatch_event("change")
            page.wait_for_timeout(300)
            page.screenshot(path=str(cut_shot))
            page.click("#chk-cutaway")

            # Test RADIUS slider (overall radial size + hitbox)
            page.locator("#rng-rad").fill("92")
            page.locator("#rng-rad").dispatch_event("change")
            page.wait_for_timeout(200)
            rad_stats = page.evaluate("() => window.XenoRockDebug.getStats()")
            assert rad_stats["hitRadius"] > before_stats["hitRadius"], (
                f"Expected RADIUS slider to enlarge hitRadius ({before_stats['hitRadius']} -> {rad_stats['hitRadius']})"
            )
            assert rad_stats["code"] != before_stats["code"], "RADIUS slider did not update genome code"

            page.click("#btn-reseed-self")
            page.wait_for_timeout(250)
            after_stats = page.evaluate("() => window.XenoRockDebug.getStats()")
            assert before_stats["code"] != after_stats["code"], "Genome code did not change after editing creator"
            assert after_stats["code"].startswith("XP1."), f"Expected XP1. code, got {after_stats['code']}"

            # Pose toggles in Studio Morph tab + Dead coloration screenshot
            dead_shot = SHOT_DIR / "xeno-dead.png"
            for pose in ("crawl", "upright", "dead", "swim"):
                page.locator(f"#panel-morph button[data-pose='{pose}']").click()
                page.wait_for_timeout(450 if pose == "dead" else 80)
                active_pose = page.locator(f"#panel-morph button[data-pose='{pose}'].is-active").count()
                assert active_pose == 1, f"Pose button {pose} did not activate"
                if pose == "dead":
                    page.screenshot(path=str(dead_shot))

            # Verify DEAD pose auto-recovers when entering Hunt and accepts forward thrust
            page.locator("#panel-morph button[data-pose='dead']").click()
            page.wait_for_timeout(120)
            page.click("#btn-enter-hunt")
            page.wait_for_timeout(240)
            dead_hunt = page.evaluate("() => window.XenoRockDebug.getStats()")
            assert dead_hunt["playmode"] == "hunt" and dead_hunt["pose"] == "swim", (
                f"Expected DEAD pose to recover to swim in Hunt, got {dead_hunt}"
            )
            page.keyboard.down("KeyW")
            page.wait_for_function(
                "() => window.XenoRockDebug.getFloorMetrics().speed > 0.25",
                timeout=8000,
            )
            page.keyboard.up("KeyW")
            dead_hunt_spd = page.evaluate("() => window.XenoRockDebug.getFloorMetrics().speed")
            assert dead_hunt_spd > 0.25, f"Expected recovered predator to accelerate after DEAD->Hunt, got speed={dead_hunt_spd}"
            page.evaluate("() => window.XenoRockDebug.setGameMode('creator')")
            page.wait_for_timeout(180)
            page.locator("#panel-morph button[data-pose='swim']").click()
            page.wait_for_timeout(120)

            assert page.evaluate("() => window.XenoRockDebug.isAttacking()") is False, "Reseed should leave creature idle before #btn-attack-chip check"
            page.click("#btn-attack-chip")
            page.wait_for_timeout(140)
            assert page.evaluate("() => window.XenoRockDebug.isAttacking()") is True, "#btn-attack-chip did not start attack animation"

            # Switch to ROSTER tab -> Save, XP1 code round-trip, + NEW character, Load, Import JSON, Delete
            page.click("#tab-vault")
            page.wait_for_timeout(180)
            page.locator("#g-name").fill("Alpha Tripod")
            page.click("#g-save")
            page.wait_for_timeout(150)
            assert page.locator("#g-list .xr-vault-row").count() >= 1, "Saved individual not shown in roster list"

            page.click("#btn-new-char")
            page.wait_for_timeout(180)
            new_char_stats = page.evaluate("() => window.XenoRockDebug.getStats()")
            assert new_char_stats["seed"] != after_stats["seed"], "+ NEW character did not generate new specimen"

            page.locator("#g-code").fill(before_stats["code"])
            page.click("#g-load")
            page.wait_for_timeout(200)
            restored = page.evaluate("() => window.XenoRockDebug.getStats()")
            assert restored["code"] == before_stats["code"], "XP1 code load did not restore genome"

            page.locator("#g-list .xr-vault-load").first.click()
            page.wait_for_timeout(200)
            reloaded = page.evaluate("() => window.XenoRockDebug.getStats()")
            assert reloaded["seed"] == after_stats["seed"], "Loading saved roster entry did not restore seed"
            assert reloaded["arch"] == after_stats["arch"], "Loading saved roster entry did not restore archetype"
            assert reloaded["nChambers"] == after_stats["nChambers"], "Loading saved roster entry did not restore chamber count"

            parsed_import = page.evaluate("""() => {
              const raw = JSON.stringify([window.XenoGenome.decode(window.XenoRockDebug.getStats().code)]);
              return window.XenoGenome.parseImportJson(raw).items.length;
            }""")
            assert parsed_import == 1, f"Expected JSON import parser to recover 1 specimen, got {parsed_import}"

            page.locator("#g-list .xr-vault-del").first.click()
            page.wait_for_timeout(150)
            assert page.locator("#g-list .xr-vault-row").count() == 0, "Delete button did not remove roster entry"
            page.click("#tab-morph")

            # Enter HUNT mode from Studio button -> verify Hunt tank, optics, joystick, strike attack animation
            page.click("#btn-enter-hunt")
            page.wait_for_timeout(500)
            hunt_mode = page.evaluate("() => window.XenoRockDebug.getGameMode()")
            assert hunt_mode == "hunt", f"Expected hunt mode after clicking HUNT IN TANK, got {hunt_mode}"
            assert page.evaluate("() => window.XenoRockDebug.getStats().studioScaleVisible") is False, "3D Studio length scale must hide in Hunt mode"
            assert page.locator("#pane-creator").is_hidden(), "Studio drawer should close when entering Hunt"
            page.screenshot(path=str(hunt_shot))

            page.click('[data-spec="ir"]')
            page.wait_for_timeout(500)
            page.screenshot(path=str(ir_shot))
            page.click('[data-spec="mag"]')
            page.wait_for_timeout(500)
            page.screenshot(path=str(mag_shot))

            assert hunt_shot.read_bytes() != ir_shot.read_bytes(), "IR toggle produced identical screenshot to VIS"
            assert ir_shot.read_bytes() != mag_shot.read_bytes(), "MAG toggle produced identical screenshot to IR"
            page.click('[data-spec="vis"]')
            page.wait_for_timeout(300)

            # Test True Ambient Light ('BIO') toggle ON, unselect via second BIO click, and unselect via LAMP click
            bio_shot = SHOT_DIR / "xeno-bio-ambient.png"
            page.click("#btn-ambient")
            page.wait_for_timeout(350)
            bio_on = page.evaluate("""() => ({
                trueAmbient: window.XenoRockDebug.getTrueAmbient(),
                bioActive: document.getElementById('btn-ambient').classList.contains('is-active'),
                bioPressed: document.getElementById('btn-ambient').getAttribute('aria-pressed'),
                lampActive: document.querySelector('[data-spec="vis"]').classList.contains('is-active')
            })""")
            assert bio_on["trueAmbient"] is True and bio_on["bioActive"] and bio_on["bioPressed"] == "true" and not bio_on["lampActive"], f"BIO ON state broken: {bio_on}"
            bio_diag = page.evaluate("""() => {
                const els = document.querySelectorAll('#btn-ambient');
                const bio = document.getElementById('btn-ambient');
                return {
                    count: els.length,
                    cls: bio.className,
                    matches: bio.matches('#btn-ambient.is-active'),
                    bg: getComputedStyle(bio).backgroundColor,
                    border: getComputedStyle(bio).borderColor,
                    color: getComputedStyle(bio).color,
                    trueAmbient: window.XenoRockDebug.getTrueAmbient()
                };
            }""")
            assert "24, 210, 140" in bio_diag["bg"], f"Expected BIO active green fill immediately, got {bio_diag}"
            page.screenshot(path=str(bio_shot))
            assert bio_shot.read_bytes() != hunt_shot.read_bytes(), "BIO true ambient toggle produced identical render to lit VIS"
            page.click("#btn-ambient")
            page.wait_for_timeout(250)
            bio_off = page.evaluate("""() => ({
                trueAmbient: window.XenoRockDebug.getTrueAmbient(),
                bioActive: document.getElementById('btn-ambient').classList.contains('is-active'),
                bioPressed: document.getElementById('btn-ambient').getAttribute('aria-pressed'),
                lampActive: document.querySelector('[data-spec="vis"]').classList.contains('is-active')
            })""")
            assert bio_off["trueAmbient"] is False and not bio_off["bioActive"] and bio_off["bioPressed"] == "false" and bio_off["lampActive"], f"BIO OFF toggle failed: {bio_off}"

            # Also verify clicking LAMP disables BIO cleanly
            page.click("#btn-ambient")
            page.wait_for_timeout(150)
            page.click('[data-spec="vis"]')
            page.wait_for_timeout(200)
            assert page.evaluate("() => !window.XenoRockDebug.getTrueAmbient() && !document.getElementById('btn-ambient').classList.contains('is-active')"), "Clicking LAMP should unselect BIO"

            # Expand + Escape collapses cleanly
            exp_btn = page.locator("[data-window-expand]")
            exp_btn.focus()
            exp_btn.click()
            page.wait_for_timeout(250)
            assert exp_btn.get_attribute("aria-pressed") == "true", "Expand button did not activate"
            page.keyboard.press("Escape")
            page.wait_for_timeout(200)
            assert exp_btn.get_attribute("aria-pressed") == "false", "Escape should collapse expanded window"

            # Twin mobile touch joysticks (SWIM + CAM), Coax, Threat, Burst, Aimed Hitbox Strike Attack
            page.click("#btn-pad-toggle")
            page.wait_for_timeout(150)
            pad_box = page.locator("#swim-pad").bounding_box()
            look_box = page.locator("#look-pad").bounding_box()
            assert pad_box and pad_box["width"] >= 60, f"Swim pad not visible after PAD toggle: {pad_box}"
            assert look_box and look_box["width"] >= 60, f"Look pad not visible after PAD toggle: {look_box}"
            page.mouse.move(pad_box["x"] + pad_box["width"] / 2, pad_box["y"] + pad_box["height"] / 2)
            page.mouse.down()
            page.mouse.move(pad_box["x"] + pad_box["width"] * 0.78, pad_box["y"] + pad_box["height"] * 0.25, steps=4)
            page.wait_for_timeout(200)
            page.mouse.up()
            page.mouse.move(look_box["x"] + look_box["width"] / 2, look_box["y"] + look_box["height"] / 2)
            page.mouse.down()
            page.mouse.move(look_box["x"] + look_box["width"] * 0.28, look_box["y"] + look_box["height"] * 0.35, steps=4)
            page.wait_for_timeout(200)
            page.mouse.up()
            page.click("#btn-pad-toggle")

            page.click("#btn-coax")
            page.wait_for_timeout(200)
            assert page.evaluate("() => window.XenoRockDebug.getStats().coaxToggle === true"), "Coax toggle failed"
            page.click("#btn-threat")
            page.wait_for_timeout(200)
            thr_stats = page.evaluate("() => window.XenoRockDebug.getStats()")
            assert thr_stats["threatToggle"] is True and thr_stats["coaxToggle"] is False, "Threat/Coax toggle mismatch"
            page.click("#btn-threat")
            page.click("#btn-burst")
            page.wait_for_timeout(160)

            # Aim at nearest quarry hitbox, confirm reticle lock, click center ATTACK -> verify side view + death/dissolution + dome camera clamp
            locked = page.evaluate("() => window.XenoRockDebug.aimAtNearestQuarry()")
            assert locked, "aimAtNearestQuarry did not achieve reticle hitbox lock"
            page.wait_for_timeout(120)
            assert page.locator("#hunt-reticle.is-locked").count() == 1, "#hunt-reticle did not show .is-locked"
            hunted_before = page.evaluate("() => window.XenoRockDebug.getStats().hunted")
            page.click("#btn-strike")
            page.wait_for_timeout(180)
            atk_stats = page.evaluate("() => ({ isAtk: window.XenoRockDebug.isAttacking(), phase: window.XenoRockDebug.getAttackPhase(), s: window.XenoRockDebug.getStats() })")
            print("Attack triggered:", atk_stats["isAtk"], atk_stats["phase"], "dying:", atk_stats["s"]["dyingCount"], "sideCam:", atk_stats["s"]["attackCamActive"])
            assert atk_stats["isAtk"], f"Expected full strike attack animation to start, got phase={atk_stats['phase']}"
            assert atk_stats["s"]["dyingCount"] >= 1, "Quarry should enter death/dissolution animation rather than popping instantly"
            assert atk_stats["s"]["attackCamActive"] is True, "Attack hit did not trigger side-view attack camera"
            page.wait_for_function(
                "() => ['rip', 'feed'].includes(window.XenoRockDebug.getAttackPhase())",
                timeout=20000,
            )
            page.wait_for_timeout(180)
            rip_stats = page.evaluate("() => ({ phase: window.XenoRockDebug.getAttackPhase(), s: window.XenoRockDebug.getStats() })")
            print("Attack rip phase:", rip_stats["phase"], "dying:", rip_stats["s"]["dyingCount"])
            page.screenshot(path=str(atk_shot))
            hunted_after = page.evaluate("() => window.XenoRockDebug.getStats().hunted")
            assert hunted_after >= hunted_before + 1, f"Aimed strike did not capture locked quarry ({hunted_before} -> {hunted_after})"

            # Verify canvas click-to-attack strikes aimed quarry cleanly
            locked2 = page.evaluate("() => window.XenoRockDebug.aimAtNearestQuarry()")
            assert locked2, "Second aimAtNearestQuarry did not achieve reticle lock"
            page.wait_for_timeout(120)
            st_box = page.locator("#stage canvas").bounding_box()
            assert st_box is not None, "Missing WebGL canvas bounding box"
            page.mouse.click(st_box["x"] + st_box["width"] * 0.5, st_box["y"] + st_box["height"] * 0.5)
            page.wait_for_timeout(160)
            hunted_click = page.evaluate("() => window.XenoRockDebug.getStats().hunted")
            assert hunted_click >= hunted_after + 1, f"Canvas click-to-attack did not capture quarry ({hunted_after} -> {hunted_click})"

            # Verify aimed jelly strike captures & pulls jelly into live jaws with Voronoi/heteropoly dissolve
            locked_j = page.evaluate("() => window.XenoRockDebug.aimAtNearestJelly()")
            assert locked_j, "aimAtNearestJelly did not achieve reticle lock"
            page.wait_for_timeout(120)
            assert page.locator("#hunt-reticle.is-locked").count() == 1, "#hunt-reticle did not show .is-locked on jelly"
            hunted_j_before = page.evaluate("() => window.XenoRockDebug.getStats().hunted")
            page.click("#btn-strike")
            page.wait_for_function(
                "() => window.XenoRockDebug.getCaptureState().activeDissolveCount >= 1",
                timeout=8000,
            )
            cap0 = page.evaluate("() => window.XenoRockDebug.getCaptureState()")
            assert cap0["activeDissolveCount"] >= 1 and cap0["activeJellyDissolves"] >= 1, (
                f"Expected captured jelly to enter dissolving jaw proxy, got {cap0}"
            )
            page.wait_for_function(
                "() => window.XenoRockDebug.getCaptureState().maxDissolveUniform > 0.05",
                timeout=20000,
            )
            cap1 = page.evaluate("() => window.XenoRockDebug.getCaptureState()")
            hunted_j_after = page.evaluate("() => window.XenoRockDebug.getStats().hunted")
            print("Jelly capture & dissolve:", cap1, "hunted:", hunted_j_before, "->", hunted_j_after)
            assert hunted_j_after >= hunted_j_before + 1, (
                f"Aimed jelly strike did not increment hunted count ({hunted_j_before} -> {hunted_j_after})"
            )
            assert cap1["activeDissolveCount"] >= 1 and cap1["maxDissolveUniform"] > 0.05, (
                f"Expected jelly to actively dissolve in heteropoly acid lysis, got {cap1}"
            )
            assert cap1["minJawDist"] is not None and cap1["minJawDist"] < 1.35, (
                f"Captured jelly drifted away from predator jaws: {cap1}"
            )

            # Test '?' controls panel + active state sync + clickable SPACE/F ATTACK button + pointer unstick recovery
            page.click("#btn-help")
            page.wait_for_timeout(160)
            assert not page.locator("#pane-controls").is_hidden(), "#pane-controls should open when clicking '?'"
            assert all_errors == [] and not check_geometry(page, "desktop_1366:help_hunt"), "Geometry error with #pane-controls open"
            page.click('#pane-controls [data-key-act="ir"]')
            page.wait_for_timeout(120)
            assert page.locator('#pane-controls [data-key-act="ir"].is-active').count() == 1, "Controls drawer IR button did not sync active state"
            page.click('#pane-controls [data-key-act="vis"]')
            page.wait_for_timeout(120)
            locked3 = page.evaluate("() => window.XenoRockDebug.aimAtNearestQuarry()")
            assert locked3, "Third aimAtNearestQuarry did not achieve reticle lock"
            hunted_help_before = page.evaluate("() => window.XenoRockDebug.getStats().hunted")
            page.click("#help-key-attack")
            page.wait_for_timeout(180)
            hunted_help_after = page.evaluate("() => window.XenoRockDebug.getStats().hunted")
            assert hunted_help_after >= hunted_help_before + 1, (
                f"Clicking ATTACK key inside '?' controls pane did not strike target ({hunted_help_before} -> {hunted_help_after})"
            )
            # Simulate interrupted pointer drag (pointerdown + window blur) and confirm camera unsticks & wheel zoom still works
            page.mouse.move(st_box["x"] + st_box["width"] * 0.5, st_box["y"] + st_box["height"] * 0.5)
            page.mouse.down()
            page.evaluate("() => window.dispatchEvent(new Event('blur'))")
            page.wait_for_timeout(120)
            assert page.evaluate("() => window.XenoRockDebug.getStats().isOrbitDragging") is False, "blur did not release stuck orbit drag"
            page.mouse.up()
            page.click("#pane-controls [data-pane-close]")
            page.wait_for_timeout(140)
            assert page.locator("#pane-controls").is_hidden(), "#pane-controls close button did not close drawer"

            # Verify Cruise watch mode ('CRUISE': swim, walk, crawl & threat on algo + free side camera & zoom)
            assert page.locator("#btn-cruise").inner_text().strip() == "CRUISE", "Expected #btn-cruise label CRUISE"
            page.click("#btn-cruise")
            page.wait_for_timeout(180)
            roam_stats = page.evaluate("() => window.XenoRockDebug.getStats()")
            assert roam_stats["freeRoam"] is True and roam_stats["roamMode"] == "walk", f"Expected cruise walk mode, got {roam_stats}"
            assert roam_stats["pose"] == "crawl", f"Expected crawl walking gait in walk roam mode, got {roam_stats['pose']}"
            assert roam_stats["attackCamActive"] is False, "Cruise must not hijack camera"
            assert roam_stats["cameraSideDot"] > 0.70, f"Cruise should open to a side view, got sideDot={roam_stats['cameraSideDot']}"
            assert roam_stats["controlsZoomEnabled"] is True and roam_stats["controlsMaxDist"] >= 50, "Cruise zoom limits missing"
            dist_before_zoom = roam_stats["cameraToPlayerDist"]
            page.mouse.move(st_box["x"] + st_box["width"] * 0.5, st_box["y"] + st_box["height"] * 0.5)
            page.mouse.wheel(0, 600)
            page.wait_for_timeout(450)
            cruise_floor = page.evaluate("() => window.XenoRockDebug.getFloorMetrics()")
            print("Cruise walk floor clearance:", cruise_floor)
            assert cruise_floor["playerY"] >= cruise_floor["playerFloorY"] + cruise_floor["minPlayerClear"] - 0.15, (
                f"Predator clipped into seabed floor during Cruise walk: {cruise_floor}"
            )
            assert cruise_floor["cameraY"] >= cruise_floor["camFloorY"] + 2.45, (
                f"Camera clipped near/below seabed floor during Cruise walk: {cruise_floor}"
            )
            dist_after_zoom = page.evaluate("() => window.XenoRockDebug.getStats().cameraToPlayerDist")
            assert dist_after_zoom > dist_before_zoom + 1.5, f"Cruise zoom out did not persist ({dist_before_zoom:.2f} -> {dist_after_zoom:.2f})"
            page.click("#btn-cruise")
            page.wait_for_timeout(120)
            assert page.evaluate("() => window.XenoRockDebug.getStats().freeRoam === false"), "Cruise did not toggle off cleanly"

            # Verify camera clamping keeps camera strictly inside dome wall planes even when forced near boundary
            cam_dist_near_wall = page.evaluate("""() => {
                window.XenoRockDebug.teleportNearWall();
                return window.XenoRockDebug.getStats().cameraDistFromCenter;
            }""")
            print(f"Camera radius near wall after clamp: {cam_dist_near_wall:.1f}m")
            assert cam_dist_near_wall <= 144.0, f"Camera escaped dome wall planes: {cam_dist_near_wall}"

            # Verify Studio CRAWL -> Hunt entry lands cleanly above seabed without clipping near ridge walls
            page.evaluate("() => window.XenoRockDebug.setGameMode('creator')")
            page.wait_for_timeout(160)
            page.locator("#panel-morph button[data-pose='crawl']").click()
            page.wait_for_timeout(120)
            page.click("#btn-enter-hunt")
            page.wait_for_timeout(240)
            crawl_floor = page.evaluate("() => window.XenoRockDebug.getFloorMetrics()")
            print("Crawl entry floor clearance:", crawl_floor)
            assert crawl_floor["playerY"] >= crawl_floor["playerFloorY"] + crawl_floor["minPlayerClear"] - 0.15, (
                f"Predator clipped into seabed floor on CRAWL entry: {crawl_floor}"
            )
            assert crawl_floor["cameraY"] >= crawl_floor["camFloorY"] + 2.45, (
                f"Camera clipped near seabed floor on CRAWL entry: {crawl_floor}"
            )
            page.evaluate("() => window.XenoRockDebug.setGameMode('creator')")
            page.wait_for_timeout(140)
            page.locator("#panel-morph button[data-pose='swim']").click()
            page.wait_for_timeout(100)
            page.evaluate("() => window.XenoRockDebug.setGameMode('hunt')")
            page.wait_for_timeout(140)

            fps_val = page.evaluate("() => window.XenoRockDebug.getStats().fps")
            print(f"Measured FPS under SwiftShader headless: {fps_val:.1f}")

            # Geometry checks across all viewports (Hunt mode, Studio pane open, Expanded + Scanner)
            print("2) Checking responsive geometry across 6 viewports...")
            for vname, vw, vh in VIEWPORTS:
                page.set_viewport_size({"width": vw, "height": vh})
                page.evaluate("() => window.XenoRockDebug.setGameMode('hunt')")
                page.wait_for_timeout(250)
                all_errors.extend(check_geometry(page, f"{vname}:hunt"))
                if vname in ("phone_portrait_320", "phone_landscape_568"):
                    page.screenshot(path=str(SHOT_DIR / f"xeno-{vname}-hunt.png"))
                    page.click("#btn-help")
                    page.wait_for_timeout(180)
                    all_errors.extend(check_geometry(page, f"{vname}:help_hunt"))
                    page.click('#pane-controls [data-pane-close]')
                    page.wait_for_timeout(140)

                # Open studio pane (switches into creator mode cleanly)
                page.click('[data-pane-toggle="pane-creator"]')
                page.wait_for_timeout(260)
                all_errors.extend(check_geometry(page, f"{vname}:studio"))
                studio_bounds = page.evaluate("() => window.XenoRockDebug.getStudioScreenBounds()")
                assert studio_bounds is not None, f"Missing Studio screen bounds at {vname}"
                assert (
                    studio_bounds["minX"] >= studio_bounds["clear"]["left"] - 10
                    and studio_bounds["maxX"] <= studio_bounds["clear"]["right"] + 10
                    and studio_bounds["minY"] >= studio_bounds["clear"]["top"] - 10
                    and studio_bounds["maxY"] <= studio_bounds["clear"]["bottom"] + 10
                ), f"Specimen clipped/occluded in Studio at {vname}: {studio_bounds}"
                if vname in ("phone_portrait_320", "phone_landscape_568"):
                    page.screenshot(path=str(SHOT_DIR / f"xeno-{vname}-studio.png"))
                page.click('#pane-creator [data-pane-close]')
                page.wait_for_timeout(150)

                # Expanded Hunt view
                page.evaluate("() => window.XenoRockDebug.setGameMode('hunt')")
                page.click("[data-window-expand]")
                page.wait_for_timeout(250)
                all_errors.extend(check_geometry(page, f"{vname}:expanded"))
                page.click("[data-window-expand]")
                page.wait_for_timeout(200)

            # Mode switching (light -> bh -> dark) & reload persistence
            print("3) Testing Acidburn mode switches and persistence...")
            page.set_viewport_size({"width": 1366, "height": 768})
            page.evaluate("() => window.AcidburnMode && window.AcidburnMode.setMode('light')")
            page.wait_for_timeout(250)
            assert page.evaluate("() => document.body.classList.contains('light-mode')")

            page.evaluate("() => window.AcidburnMode && window.AcidburnMode.setMode('bh')")
            page.wait_for_timeout(350)
            page.reload(wait_until="networkidle")
            page.wait_for_timeout(400)
            assert page.evaluate("() => document.body.classList.contains('bh-mode')"), "BH mode did not persist on reload"
            page.evaluate("() => window.AcidburnMode && window.AcidburnMode.setMode('dark')")

            # Return to /maps and verify Xeno Rock card present
            print("4) Testing return to /maps...")
            page.click('a[href="/maps"]')
            page.wait_for_load_state("networkidle")
            page.wait_for_timeout(350)
            assert "maps" in page.url, f"Expected /maps navigation, got {page.url}"
            assert page.locator('a[href*="xeno-rock.html"]').count() >= 1, "Xeno Rock missing on /maps"

            # Reduced motion test
            print("5) Testing prefers-reduced-motion & WebGL fallback...")
            rm_ctx = browser.new_context(
                viewport={"width": 1366, "height": 768},
                reduced_motion="reduce",
            )
            rm_page = rm_ctx.new_page()
            rm_page.on("pageerror", lambda err: page_errors.append(str(err)))
            rm_page.goto(f"{base_url}/xeno-rock.html", wait_until="networkidle")
            rm_page.wait_for_timeout(400)
            rm_ctx.close()

            # WebGL failure fallback test
            fb_ctx = browser.new_context(viewport={"width": 1366, "height": 768})
            fb_page = fb_ctx.new_page()
            fb_page.add_init_script(
                "HTMLCanvasElement.prototype.getContext = function(type) { if (type && type.includes('webgl')) return null; return null; };"
            )
            fb_page.goto(f"{base_url}/xeno-rock.html", wait_until="networkidle")
            fb_page.wait_for_timeout(300)
            err_visible = fb_page.locator("#err").is_visible()
            err_txt = fb_page.locator("#err").text_content()
            fb_ctx.close()
            assert err_visible and "WEBGL" in (err_txt or ""), f"WebGL fallback did not render properly: {err_visible} {err_txt}"

            context.close()

            # Shared-style inheritance probe via intercepted css/acidburn.css (no disk mutation)
            acidburn_body = (ROOT / "css" / "acidburn.css").read_text(encoding="utf-8") + "\n.section-header h2 { color: rgb(12, 34, 56); }\n"
            probe_ctx = browser.new_context(viewport={"width": 1280, "height": 720})
            probe_page = probe_ctx.new_page()
            probe_page.route("**/css/acidburn.css", lambda route: route.fulfill(status=200, content_type="text/css", body=acidburn_body))
            probe_page.goto(f"{base_url}/xeno-rock.html", wait_until="domcontentloaded", timeout=30000)
            probe_color = probe_page.evaluate("() => getComputedStyle(document.querySelector('.section-header h2')).color")
            probe_ctx.close()
            assert probe_color == "rgb(12, 34, 56)", f"Shared stylesheet probe failed: {probe_color}"

            browser.close()

            assert not page_errors, f"Page errors detected: {page_errors}"
            assert not console_errors, f"Console errors detected: {console_errors}"
            assert not all_errors, "Geometry errors:\n" + "\n".join(all_errors)
            print("ALL XENO ROCK BROWSER CHECKS PASSED.")

    finally:
        srv.terminate()
        srv.wait(timeout=5)


if __name__ == "__main__":
    main()
