import os
import socket
import subprocess
import sys
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
SHOT_DIR = Path(
    r"C:\Users\exast\.gemini\antigravity-cli\brain\d23bab37-5664-48f3-9f87-6051ef34cefb\scratch"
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
                if (cst.display === 'none' || cst.visibility === 'hidden') return;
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
            page.goto(f"{base_url}/xeno-rock.html", wait_until="networkidle")
            page.wait_for_function(
                "() => window.XenoRockDebug && window.XenoRockDebug.getStats().code",
                timeout=10000,
            )
            page.wait_for_timeout(800)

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

            # Screenshot VIS + IR + MAG + Forge + Vault and verify visual color changes
            vis_shot = SHOT_DIR / "xeno-vis.png"
            ir_shot = SHOT_DIR / "xeno-ir.png"
            mag_shot = SHOT_DIR / "xeno-mag.png"
            forge_shot = SHOT_DIR / "xeno-forge.png"
            cut_shot = SHOT_DIR / "xeno-cutaway.png"

            page.screenshot(path=str(vis_shot))
            page.click('[data-spec="ir"]')
            page.wait_for_timeout(500)
            page.screenshot(path=str(ir_shot))
            page.click('[data-spec="mag"]')
            page.wait_for_timeout(500)
            page.screenshot(path=str(mag_shot))

            assert vis_shot.read_bytes() != ir_shot.read_bytes(), "IR toggle produced identical screenshot to VIS"
            assert ir_shot.read_bytes() != mag_shot.read_bytes(), "MAG toggle produced identical screenshot to IR"
            page.click('[data-spec="vis"]')
            page.wait_for_timeout(300)

            # Creator interactions: Open Forge, click Tripod plan, enable cutaway, move Ornate dial, reseed
            forge_btn = page.locator('[data-pane-toggle="pane-forge"]')
            forge_btn.click()
            page.wait_for_timeout(250)
            page.screenshot(path=str(forge_shot))
            before_stats = page.evaluate("() => window.XenoRockDebug.getStats()")

            page.click('[data-arch="tripod"]')
            page.click("#chk-cutaway")
            page.locator("#rng-orn").fill("88")
            page.locator("#rng-orn").dispatch_event("change")
            page.wait_for_timeout(300)
            page.screenshot(path=str(cut_shot))
            page.click("#chk-cutaway")

            page.click("#btn-reseed-self")
            page.wait_for_timeout(250)
            after_stats = page.evaluate("() => window.XenoRockDebug.getStats()")
            assert before_stats["code"] != after_stats["code"], "Genome code did not change after editing creator"
            assert after_stats["code"].startswith("XP1."), f"Expected XP1. code, got {after_stats['code']}"

            # Close Forge -> Open Vault -> Test save, list load, delete, and XP1 code round-trip
            page.keyboard.press("Escape")
            page.wait_for_timeout(150)
            assert page.locator("#pane-forge").is_hidden(), "Escape did not close Forge pane"

            page.click('[data-pane-toggle="pane-vault"]')
            page.wait_for_timeout(200)
            page.locator("#g-name").fill("Alpha Tripod")
            page.click("#g-save")
            page.wait_for_timeout(150)
            assert page.locator("#g-list .xr-vault-row").count() >= 1, "Saved individual not shown in vault list"

            page.locator("#g-code").fill(before_stats["code"])
            page.click("#g-load")
            page.wait_for_timeout(200)
            restored = page.evaluate("() => window.XenoRockDebug.getStats()")
            assert restored["code"] == before_stats["code"], "XP1 code load did not restore genome"

            # Load back from saved list ("Alpha Tripod" keeps same seed/arch/nChambers, updates n), then test import/delete
            page.locator("#g-list .xr-vault-load").first.click()
            page.wait_for_timeout(200)
            reloaded = page.evaluate("() => window.XenoRockDebug.getStats()")
            assert reloaded["seed"] == after_stats["seed"], "Loading saved vault entry did not restore seed"
            assert reloaded["arch"] == after_stats["arch"], "Loading saved vault entry did not restore archetype"
            assert reloaded["nChambers"] == after_stats["nChambers"], "Loading saved vault entry did not restore chamber count"

            parsed_import = page.evaluate("""() => {
              const raw = JSON.stringify([window.XenoGenome.decode(window.XenoRockDebug.getStats().code)]);
              return window.XenoGenome.parseImportJson(raw).items.length;
            }""")
            assert parsed_import == 1, f"Expected JSON import parser to recover 1 specimen, got {parsed_import}"

            page.locator("#g-list .xr-vault-del").first.click()
            page.wait_for_timeout(150)
            assert page.locator("#g-list .xr-vault-row").count() == 0, "Delete button did not remove vault entry"

            # Pose toggles in Forge
            page.click("[data-pane-toggle='pane-forge']")
            page.wait_for_timeout(150)
            for pose in ("crawl", "upright", "dead", "swim"):
                page.locator(f"#pane-forge button[data-pose='{pose}']").click()
                page.wait_for_timeout(80)
                active_pose = page.locator(f"#pane-forge button[data-pose='{pose}'].is-active").count()
                assert active_pose == 1, f"Pose button {pose} did not activate"
            page.click("[data-pane-toggle='pane-vault']")
            page.wait_for_timeout(150)

            # Escape closes pane, expand + second Escape collapses + restores focus
            page.keyboard.press("Escape")
            page.wait_for_timeout(150)
            assert page.locator("#pane-vault").is_hidden(), "Escape did not close Vault pane"

            exp_btn = page.locator("[data-window-expand]")
            exp_btn.focus()
            exp_btn.click()
            page.wait_for_timeout(250)
            page.click('[data-pane-toggle="pane-forge"]')
            page.wait_for_timeout(200)
            page.keyboard.press("Escape")
            page.wait_for_timeout(150)
            assert page.locator("#pane-forge").is_hidden(), "First Escape in expanded window should close pane"
            assert exp_btn.get_attribute("aria-pressed") == "true", "First Escape should not collapse expanded window"
            page.keyboard.press("Escape")
            page.wait_for_timeout(200)
            assert exp_btn.get_attribute("aria-pressed") == "false", "Second Escape should collapse expanded window"

            # Threat display, Hunt & Swim test
            page.click("#btn-threat")
            page.wait_for_timeout(250)
            page.click("#btn-threat")
            page.keyboard.down("KeyW")
            page.wait_for_timeout(350)
            page.keyboard.up("KeyW")
            page.click("#btn-burst")
            page.wait_for_timeout(200)
            page.evaluate("() => window.XenoRockDebug.captureNearest()")
            page.wait_for_timeout(350)
            hunt_text = page.locator("#hud-hunt").text_content()
            assert "01/06" in hunt_text, f"Expected hunt 01/06 after capture, got {hunt_text}"

            fps_val = page.evaluate("() => window.XenoRockDebug.getStats().fps")
            print(f"Measured FPS under SwiftShader headless: {fps_val:.1f}")

            # Geometry checks across all viewports (collapsed, pane open, expanded)
            print("2) Checking responsive geometry across 6 viewports...")
            for vname, vw, vh in VIEWPORTS:
                page.set_viewport_size({"width": vw, "height": vh})
                page.wait_for_timeout(250)
                all_errors.extend(check_geometry(page, f"{vname}:collapsed"))

                # Open forge pane
                page.click('[data-pane-toggle="pane-forge"]')
                page.wait_for_timeout(200)
                all_errors.extend(check_geometry(page, f"{vname}:forge"))
                if vname in ("phone_portrait_320", "phone_landscape_568"):
                    page.screenshot(path=str(SHOT_DIR / f"xeno-{vname}.png"))
                page.click('#pane-forge [data-pane-close]')
                page.wait_for_timeout(150)

                # Expanded
                page.click("[data-window-expand]")
                page.wait_for_timeout(250)
                all_errors.extend(check_geometry(page, f"{vname}:expanded"))
                page.click('[data-pane-toggle="pane-arena"]')
                page.wait_for_timeout(200)
                all_errors.extend(check_geometry(page, f"{vname}:expanded_scan"))
                page.click('#pane-arena [data-pane-close]')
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
