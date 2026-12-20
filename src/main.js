// Entry point of the page, loaded by index.html as a module. Module scripts run once
// the HTML is parsed, so every chart can find its elements straight away.
// d3, topojson and d3-sankey are classic CDN scripts loaded before this one (globals).
import { initSpikeMap } from "./charts/spike-map.js";
import { initBubble } from "./charts/bubble.js";
import { initRace } from "./charts/race-controls.js";
import { initSankey } from "./charts/sankey.js";
import { initChoropleth } from "./charts/choropleth.js";

// Smooth scroll to in-page links, keeping the target clear of the fixed nav bar
function initSmoothScroll() {
    document.querySelectorAll('a[href^="#"]').forEach(anchor => {
        anchor.addEventListener('click', event => {
            const target = document.getElementById(anchor.getAttribute('href').substring(1));
            if (!target) return;
            event.preventDefault();
            const offset = target.offsetTop - document.querySelector('nav').offsetHeight;
            window.scrollTo({ top: offset, behavior: 'smooth' });
        });
    });
}

// One chart failing to start must not stop the others
for (const init of [initSmoothScroll, initSpikeMap, initBubble, initRace, initSankey, initChoropleth]) {
    try {
        init();
    } catch (error) {
        console.error(`${init.name} failed:`, error);
    }
}
