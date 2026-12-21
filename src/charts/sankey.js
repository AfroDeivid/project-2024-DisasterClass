import { DataCache, DataFiles } from "../shared/data.js";
import { DisasterPalette } from "../shared/palette.js";
import { ChartTooltip } from "../shared/tooltip.js";
import { ChartStatus } from "../shared/status.js";

// Two drawings, chosen when the chart is drawn: below 640 px of container a narrower one
// with short month names, whose text the CSS enlarges (.is-compact) so it stays readable
// once scaled down. The margins leave room for the labels: disaster types left of their
// bars, months right of theirs.
const COMPACT_BELOW = 640;
const LAYOUTS = {
    wide: {width: 960, height: 600, margin: {top: 10, right: 100, bottom: 10, left: 170}},
    compact: {width: 480, height: 640, margin: {top: 10, right: 52, bottom: 10, left: 140}},
};

// Created by initSankey()
let svgRoot, svg, tooltip, layout, loaded = false;

function createSvg() {
    svgRoot = d3.select("#chart-sankey").append("svg")
        .attr("role", "img")
        .attr("aria-label", "Sankey diagram linking each selected disaster type, on the left, to the months in which "
            + "those disasters started, on the right. The width of a link shows how many disasters started in that month.");
    svg = svgRoot.append("g");
}

function currentLayout() {
    const container = document.getElementById("chart-sankey");
    return container.clientWidth < COMPACT_BELOW ? LAYOUTS.compact : LAYOUTS.wide;
}

// Sets the drawing's size for a layout and returns the inner width and height
function applyLayout(next) {
    layout = next;
    const {width, height, margin} = layout;
    svgRoot.attr("viewBox", [0, 0, width, height]).classed("is-compact", layout === LAYOUTS.compact);
    svg.attr("transform", `translate(${margin.left},${margin.top})`);
    return [width - margin.left - margin.right, height - margin.top - margin.bottom];
}

const sankey = d3.sankey()
    .nodeWidth(12)
    .nodePadding(12)
    // Months in calendar order (so seasons read top to bottom); disaster types by size.
    // Without this, d3-sankey sorts every column by size.
    .nodeSort((a, b) => {
        const ia = monthOrder.indexOf(a.name), ib = monthOrder.indexOf(b.name);
        if (ia !== -1 && ib !== -1) return ia - ib;
        return b.value - a.value;
    });

// Shared colours (src/shared/palette.js): disaster types coloured, months neutral
const color = name => monthOrder.includes(name) ? DisasterPalette.neutral : DisasterPalette.type(name);

// Define the order of the months
const monthOrder = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
];

function updateChart() {
    const checkboxes = document.querySelectorAll('.disaster-checkbox');
    const selectedDisasters = Array.from(checkboxes)
                                   .filter(checkbox => checkbox.checked)
                                   .map(checkbox => checkbox.value);

    const selectedHemisphere = document.querySelector('input[name="hemisphere"]:checked').value;

    const panel = document.getElementById('chart-sankey').closest('.chart-panel');
    if (!loaded) ChartStatus.loading(panel);

    DataCache.csv(DataFiles.sankey).then(data => {
        loaded = true;
        ChartStatus.clear(panel);
        data = data.filter(d => selectedDisasters.includes(d["Disaster Type"]) && d["Hemisphere"] === selectedHemisphere);

        const graph = {nodes: [], links: []};
        const nodesMap = {};

        // Create a set to track unique months
        const monthsSet = new Set();

        data.forEach(d => {
            if (!nodesMap[d["Disaster Type"]]) {
                nodesMap[d["Disaster Type"]] = {name: d["Disaster Type"]};
                graph.nodes.push(nodesMap[d["Disaster Type"]]);
            }
            if (!nodesMap[d["Start Month"]]) {
                nodesMap[d["Start Month"]] = {name: d["Start Month"]};
                graph.nodes.push(nodesMap[d["Start Month"]]);
            }
            graph.links.push({
                source: nodesMap[d["Disaster Type"]],
                target: nodesMap[d["Start Month"]],
                value: +d["Occurrences"]
            });

            // Add the month to the set
            monthsSet.add(d["Start Month"]);
        });

        // Sort the nodes to ensure months are in the correct order
        graph.nodes.sort((a, b) => {
            if (monthOrder.includes(a.name) && monthOrder.includes(b.name)) {
                return monthOrder.indexOf(a.name) - monthOrder.indexOf(b.name);
            }
            return 0;
        });

        // Sort links to ensure consistent rendering
        graph.links.sort((a, b) => {
            if (monthOrder.includes(a.target.name) && monthOrder.includes(b.target.name)) {
                return monthOrder.indexOf(a.target.name) - monthOrder.indexOf(b.target.name);
            }
            return 0;
        });

        const [innerWidth, innerHeight] = applyLayout(currentLayout());
        sankey.extent([[1, 1], [innerWidth - 1, innerHeight - 5]]);
        sankey(graph);

        svg.selectAll("*").remove();

        const isMonth = d => monthOrder.includes(d.name);
        const showTooltip = (event, html) => {
            tooltip.transition().duration(200).style("opacity", 1);
            tooltip.html(html)
                   .style("left", (event.pageX + 5) + "px")
                   .style("top", (event.pageY - 28) + "px");
        };
        const hideTooltip = () => tooltip.transition().duration(500).style("opacity", 0);

        const links = svg.append("g")
            .attr("class", "links")
            .attr("fill", "none")
            .selectAll("path")
            .data(graph.links)
            .enter().append("path")
            .attr("d", d3.sankeyLinkHorizontal())
            .attr("stroke", d => color(d.source.name))  // links take the colour of their disaster type
            .attr("stroke-width", d => Math.max(1, d.width));

        // Hovering a band, a disaster type or a month brings its bands forward and fades the rest
        const highlight = keep => links.classed("is-faded", l => !keep(l)).classed("is-active", keep);
        const unhighlight = () => links.classed("is-faded", false).classed("is-active", false);

        links
            .on("mouseover", (event, d) => {
                highlight(l => l === d);
                showTooltip(event, ChartTooltip.html({
                    color: color(d.source.name),
                    title: `${d.source.name} → ${d.target.name}`,
                    value: ChartTooltip.number(d.value),
                    valueLabel: "Disasters",
                }));
            })
            .on("mouseout", () => { unhighlight(); hideTooltip(); });

        const node = svg.append("g")
            .attr("class", "nodes")
            .selectAll("g")
            .data(graph.nodes)
            .enter().append("g")
            .attr("class", d => isMonth(d) ? "node node-month" : "node node-type")
            .on("mouseover", (event, d) => {
                highlight(l => (isMonth(d) ? l.target : l.source) === d);
                showTooltip(event, ChartTooltip.html({
                    color: color(d.name),
                    title: isMonth(d) ? `Started in ${d.name}` : d.name,
                    value: ChartTooltip.number(d.value),
                    valueLabel: "Disasters",
                }));
            })
            .on("mouseout", () => { unhighlight(); hideTooltip(); });

        node.append("rect")
            .attr("x", d => d.x0)
            .attr("y", d => d.y0)
            .attr("height", d => Math.max(1, d.y1 - d.y0))
            .attr("width", d => d.x1 - d.x0)
            .attr("rx", 2)
            .attr("fill", d => color(d.name));

        // Disaster types: name and count, left of the bar. Months: name, right of the bar.
        // In the compact drawing, months are shortened and long type names take two lines.
        const compact = layout === LAYOUTS.compact;
        const labelX = d => isMonth(d) ? d.x1 + 10 : d.x0 - 10;
        const labelLines = d => {
            if (isMonth(d)) return [{text: compact ? d.name.slice(0, 3) : d.name, cls: "node-name"}];
            const names = compact && d.name.length > 11 ? d.name.split(" ") : [d.name];
            const lines = names.map(text => ({text, cls: "node-name"}));
            // the count only where the bar is tall enough for one more line
            if (d.y1 - d.y0 >= 12 * (lines.length + 1)) lines.push({text: ChartTooltip.number(d.value), cls: "node-count"});
            return lines;
        };
        node.append("text")
            .attr("y", d => (d.y1 + d.y0) / 2)
            .attr("text-anchor", d => isMonth(d) ? "start" : "end")
            .each(function (d) {
                const lines = labelLines(d);
                lines.forEach((line, i) => d3.select(this).append("tspan")
                    .attr("class", line.cls)
                    .attr("x", labelX(d))
                    // centre the block of lines on the bar
                    .attr("dy", i === 0 ? `${0.35 - (lines.length - 1) * 0.575}em` : "1.15em")
                    .text(line.text));
            });
        spreadLabels(node.filter(d => !isMonth(d)).select("text"), innerHeight + layout.margin.bottom);
    }, error => { // a failed load only, not an error while drawing
        console.error("Failed to load data: ", error);
        ChartStatus.error(panel, updateChart);
    });
}

// Small disaster types sit close together: move their labels apart where they would overlap,
// measured as drawn, keeping them within 0 and maxY
function spreadLabels(labels, maxY) {
    const gap = 2;
    const items = labels.nodes()
        .map(el => ({el, box: el.getBBox()}))
        .filter(item => item.box.height > 0)       // not laid out (hidden): leave as is
        .sort((a, b) => a.box.y - b.box.y);
    items.forEach(item => item.top = item.box.y);
    items.forEach((item, i) => {                    // push down past the one above
        if (i > 0) item.top = Math.max(item.top, items[i - 1].top + items[i - 1].box.height + gap);
    });
    for (let i = items.length - 1; i >= 0; i--) {    // then pull back up from the bottom
        const limit = i === items.length - 1 ? maxY : items[i + 1].top - gap;
        items[i].top = Math.max(0, Math.min(items[i].top, limit - items[i].box.height));
    }
    items.forEach(item => d3.select(item.el).attr("transform", `translate(0,${item.top - item.box.y})`));
}

export function initSankey() {
    createSvg();
    tooltip = d3.select("#tooltip-sankey");

    // Redraw when a disaster type or the hemisphere changes
    document.querySelectorAll('.disaster-checkbox').forEach(checkbox => {
        // The chips double as the legend: each dot takes its disaster type's colour
        const chip = document.querySelector(`label[for="${checkbox.id}"]`);
        if (chip) chip.style.setProperty("--dot", DisasterPalette.type(checkbox.value));
        checkbox.addEventListener('change', updateChart);
    });
    document.querySelectorAll('input[name="hemisphere"]').forEach(radio => {
        radio.addEventListener('change', updateChart);
    });
    // Redraw only when the container crosses the compact threshold
    window.addEventListener('resize', () => {
        if (loaded && currentLayout() !== layout) updateChart();
    });

    updateChart();
}
