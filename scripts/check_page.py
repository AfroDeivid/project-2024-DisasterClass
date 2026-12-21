"""Load the page in a headless browser and check that every chart works.

    uv run --with playwright python scripts/check_page.py [--screenshots DIR]

The first time, install the browser it drives:

    uv run --with playwright python -m playwright install chromium

It serves the repository on 127.0.0.1 (a free port, stopped at the end), opens the page
and checks, chart by chart, that each one draws and answers its controls, with no error
in the browser console. It also checks the error state ("Try again" after a failed load),
the race chart in a time zone west of Greenwich, and the phone layout. Each check prints
a line; the exit code is 1 if any failed. --screenshots saves a full-page screenshot per
layout into DIR (keep it outside the repository).
"""

import argparse
import functools
import http.server
import sys
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
LOADED_TIMEOUT = 20_000  # ms for every chart's data to load


class Checks:
    def __init__(self):
        self.failed = 0

    def check(self, name, ok, detail=""):
        print(f"  {'ok  ' if ok else 'FAIL'} {name}" + (f": {detail}" if detail else ""))
        if not ok:
            self.failed += 1

    def run(self, name, step, *args):
        """Run one group of checks; a step that raises counts as a failure and the next runs."""
        try:
            step(*args)
        except Exception as error:
            self.check(f"{name} could not finish", False, str(error).splitlines()[0])


def serve():
    """The repository on 127.0.0.1, on a free port, in a background thread."""
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass

    handler = functools.partial(Quiet, directory=str(ROOT))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


def open_page(browser, url, errors, **context_options):
    context = browser.new_context(viewport={"width": 1400, "height": 1000}, **context_options)
    page = context.new_page()
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(url, wait_until="networkidle")
    return page


def wait_loaded(page):
    """Every chart has drawn and no panel shows its loading message."""
    page.wait_for_function(
        """() => document.querySelectorAll('#spike_map .map path').length > 0
              && document.querySelectorAll('#chart-bubble circle').length > 0
              && document.querySelectorAll('#bar-chart-race-container svg rect').length > 0
              && document.querySelectorAll('#chart-sankey .links path').length > 0
              && document.querySelectorAll('#choropleth_map path').length > 0
              && !document.querySelector('.chart-panel.has-status')""",
        timeout=LOADED_TIMEOUT,
    )


def count(page, selector):
    return page.evaluate("s => document.querySelectorAll(s).length", selector)


def set_spike_year(page, year):
    page.evaluate(
        """y => { const s = document.getElementById('timeSlider');
                  s.value = new Date(y, 6, 1).getTime();
                  s.dispatchEvent(new Event('input', { bubbles: true })); }""",
        year,
    )
    page.wait_for_timeout(600)


def race_year(page):
    return page.evaluate(
        """() => [...document.querySelectorAll('#bar-chart-race-container svg text')]
                   .map(t => t.textContent).find(t => /^\\d{4}$/.test(t))"""
    )


def note(page, element_id):
    return page.evaluate(
        "id => { const n = document.getElementById(id); return n.hidden ? '' : n.textContent; }", element_id
    )


def check_spike_map(page, c):
    print("Spike map")
    c.check("countries drawn", count(page, "#spike_map .map path") > 100)
    set_spike_year(page, 2010)
    c.check("spikes drawn in 2010", count(page, "#spike_map .spikes path") > 100,
            f"{count(page, '#spike_map .spikes path')} spikes")
    summary = page.text_content("#spike-location-summary")
    c.check("position summary computed", summary.startswith("The map shows"), summary)
    page.select_option("#magnitudeSelect", "Total Damage, Adjusted ('000 US$)")
    page.wait_for_timeout(600)
    damage_note = note(page, "spike-measure-note")
    c.check("damage measure: note says where the timeline ends", "no figures after" in damage_note, damage_note)
    page.select_option("#magnitudeSelect", "Total Deaths")
    page.wait_for_timeout(600)
    c.check("deaths measure: no note", note(page, "spike-measure-note") == "")


def check_bubble(page, c):
    print("Bubble chart")
    c.check("one bubble per disaster type", count(page, "#chart-bubble circle") >= 6,
            f"{count(page, '#chart-bubble circle')} circles")


def check_race(page, c):
    print("Race chart")
    c.check("bars drawn", count(page, "#bar-chart-race-container svg rect") > 0)
    c.check("starts in 2000", race_year(page) == "2000", f"year shown: {race_year(page)}")
    race_note = note(page, "race-measure-note")
    c.check("damage measure: note says where the race ends", "no figures after" in race_note, race_note)


def check_sankey(page, c):
    print("Sankey")
    north = count(page, "#chart-sankey .links path")
    c.check("flows drawn (northern hemisphere)", north > 0, f"{north} flows")
    page.click('label[for="southern"]')  # the radio itself is hidden behind its styled label
    page.wait_for_timeout(600)
    south = count(page, "#chart-sankey .links path")
    c.check("flows drawn (southern hemisphere)", south > 0, f"{south} flows")
    page.click('label[for="northern"]')
    page.wait_for_timeout(600)
    page.locator("#chart-sankey .node-type rect").first.hover()
    faded = count(page, "#chart-sankey .links path.is-faded")
    c.check("hovering a type fades the other flows", faded > 0, f"{faded} faded")
    page.mouse.move(0, 0)


def check_choropleth(page, c):
    print("Choropleth")
    filled = page.evaluate(
        """() => [...document.querySelectorAll('#choropleth_map path')]
                   .filter(p => p.__data__?.properties && !p.getAttribute('fill').startsWith('url(')).length"""
    )
    c.check("countries with data", filled > 150, f"{filled} countries")
    page.select_option("#viewMode", "disasterType")
    page.wait_for_timeout(600)
    c.check("subgroup view draws", count(page, "#choropleth_map path") > 150)
    page.select_option("#viewMode", "category")


def check_error_state(browser, url, c):
    print("Error state")
    errors = []
    context = browser.new_context(viewport={"width": 1400, "height": 1000})
    page = context.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    blocked = {"on": True}
    page.route("**/data/emdat-site.csv", lambda route: route.abort() if blocked["on"] else route.continue_())
    page.goto(url, wait_until="networkidle")
    button = page.locator("#main-container_spike .chart-status button")
    try:
        button.wait_for(timeout=LOADED_TIMEOUT)
        shown = True
    except Exception:
        shown = False
    c.check("a failed load shows the error and Try again", shown)
    if shown:
        blocked["on"] = False
        button.click()
        try:
            page.wait_for_function(
                "() => document.querySelectorAll('#spike_map .map path').length > 0"
                " && !document.querySelector('#main-container_spike.has-status')",
                timeout=LOADED_TIMEOUT,
            )
            recovered = True
        except Exception:
            recovered = False
        c.check("Try again loads the chart", recovered)
    c.check("no script error", not errors, "; ".join(errors[:3]))
    context.close()


def check_time_zone(browser, url, c, year_here, note_here):
    print("Race chart west of Greenwich (America/New_York)")
    errors = []
    page = open_page(browser, url, errors, timezone_id="America/New_York")
    wait_loaded(page)
    c.check("same first year", race_year(page) == year_here, f"{race_year(page)} (here {year_here})")
    c.check("same last year in the note", note(page, "race-measure-note") == note_here,
            note(page, "race-measure-note"))
    page.context.close()


def check_phone(browser, url, c, screenshots):
    print("Phone layout (400 px)")
    errors = []
    context = browser.new_context(viewport={"width": 400, "height": 900}, device_scale_factor=2)
    page = context.new_page()
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.goto(url, wait_until="networkidle")
    wait_loaded(page)
    overflow = page.evaluate("() => document.documentElement.scrollWidth - document.documentElement.clientWidth")
    c.check("no sideways scrolling", overflow <= 0, f"{overflow} px too wide")
    # The Sankey's compact drawing must keep every label inside the chart, and apart
    outside, overlaps = page.evaluate(
        """() => {
            const svg = document.querySelector('#chart-sankey svg'), r = svg.getBoundingClientRect();
            const boxes = [...svg.querySelectorAll('text')].map(t => [t.textContent, t.getBoundingClientRect()]);
            const outside = boxes.filter(([, b]) => b.left < r.left - 1 || b.right > r.right + 1).map(([s]) => s);
            const overlaps = [];
            boxes.forEach(([s, a], i) => boxes.slice(i + 1).forEach(([t, b]) => {
                if (a.left < b.right && b.left < a.right && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlaps.push(s + ' / ' + t);
            }));
            return [outside, overlaps];
        }"""
    )
    c.check("Sankey labels inside the chart", not outside, ", ".join(outside))
    c.check("Sankey labels do not overlap", not overlaps, ", ".join(overlaps))
    c.check("no console error", not errors, "; ".join(errors[:3]))
    if screenshots:
        page.screenshot(path=str(screenshots / "page-400.png"), full_page=True)
    context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--screenshots", type=Path, help="folder for full-page screenshots")
    args = parser.parse_args()
    if args.screenshots:
        args.screenshots.mkdir(parents=True, exist_ok=True)

    server = serve()
    url = f"http://127.0.0.1:{server.server_address[1]}/"
    c = Checks()
    with sync_playwright() as p:
        browser = p.chromium.launch()
        errors = []
        page = open_page(browser, url, errors)
        print(f"Page at {url}")
        try:
            wait_loaded(page)
            c.check("every chart loaded", True)
        except Exception:
            c.check("every chart loaded", False, f"not within {LOADED_TIMEOUT // 1000} s")
        for name, step in (("Spike map", check_spike_map), ("Bubble chart", check_bubble),
                           ("Race chart", check_race), ("Sankey", check_sankey),
                           ("Choropleth", check_choropleth)):
            c.run(name, step, page, c)
        if args.screenshots:
            page.screenshot(path=str(args.screenshots / "page-1400.png"), full_page=True)
        year_here, note_here = race_year(page), note(page, "race-measure-note")
        print("Console")
        c.check("no error on the page", not errors, "; ".join(errors[:3]))
        page.context.close()

        c.run("Error state", check_error_state, browser, url, c)
        c.run("Time zone", check_time_zone, browser, url, c, year_here, note_here)
        c.run("Phone layout", check_phone, browser, url, c, args.screenshots)
        browser.close()
    server.shutdown()

    print("All checks passed." if not c.failed else f"{c.failed} check(s) failed.")
    sys.exit(1 if c.failed else 0)


if __name__ == "__main__":
    main()
