import { DataCache } from "../shared/data.js";
import { DisasterPalette } from "../shared/palette.js";
import { ChartTooltip } from "../shared/tooltip.js";
import { ChartStatus } from "../shared/status.js";

const margin = {top: 10, right: 10, bottom: 10, left: 10};
const width = 960 - margin.left - margin.right;
const height = 600 - margin.top - margin.bottom;

// Created by initSankey()
let svg, tooltip, loaded = false;

function createSvg() {
    return d3.select("#chart-sankey").append("svg")
        .attr("viewBox", [0, 0, width + margin.left + margin.right, height + margin.top + margin.bottom])
        .attr("width", width + margin.left + margin.right)
        .attr("height", height + margin.top + margin.bottom)
        .attr("role", "img")
        .attr("aria-label", "Sankey diagram linking each selected disaster type, on the left, to the months in which "
            + "those disasters started, on the right. The width of a link shows how many disasters started in that month.")
        .append("g")
        .attr("transform", `translate(${margin.left},${margin.top})`);
}

const sankey = d3.sankey()
    .nodeWidth(15)
    .nodePadding(10)
    // Months in calendar order (so seasons read top to bottom); disaster types by size.
    // Without this, d3-sankey sorts every column by size.
    .nodeSort((a, b) => {
        const ia = monthOrder.indexOf(a.name), ib = monthOrder.indexOf(b.name);
        if (ia !== -1 && ib !== -1) return ia - ib;
        return b.value - a.value;
    })
    .extent([[1, 1], [width - 1, height - 5]]);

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

    DataCache.csv("data/sankey.csv").then(data => {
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

        sankey(graph);

        svg.selectAll("*").remove();

        const link = svg.append("g")
            .attr("class", "links")
            .attr("fill", "none")
            .attr("stroke-opacity", 0.35)
            .selectAll("path")
            .data(graph.links)
            .enter().append("path")
            .attr("d", d3.sankeyLinkHorizontal())
            .attr("stroke", d => color(d.source.name))  // links take the colour of their disaster type
            .attr("stroke-width", d => Math.max(1, d.width))
            .on("mouseover", (event, d) => {
                d3.select(event.currentTarget).attr("stroke-opacity", 0.75);
                tooltip.transition()
                       .duration(200)
                       .style("opacity", 1);
                tooltip.html(ChartTooltip.html({
                           color: color(d.source.name),
                           title: `${d.source.name} → ${d.target.name}`,
                           value: ChartTooltip.number(d.value),
                           valueLabel: "Occurrences",
                       }))
                       .style("left", (event.pageX + 5) + "px")
                       .style("top", (event.pageY - 28) + "px");
            })
            .on("mouseout", event => {
                d3.select(event.currentTarget).attr("stroke-opacity", null);
                tooltip.transition()
                       .duration(500)
                       .style("opacity", 0);
            });

        const node = svg.append("g")
            .attr("class", "nodes")
            .attr("font-family", "sans-serif")
            .attr("font-size", 10)
            .selectAll("g")
            .data(graph.nodes)
            .enter().append("g");

        node.append("rect")
            .attr("x", d => d.x0)
            .attr("y", d => d.y0)
            .attr("height", d => d.y1 - d.y0)
            .attr("width", d => d.x1 - d.x0)
            .attr("fill", d => color(d.name))
            .attr("stroke", "#000");

        node.append("text")
            .attr("x", d => d.x0 - 6)
            .attr("y", d => (d.y1 + d.y0) / 2)
            .attr("dy", "0.35em")
            .attr("text-anchor", "end")
            .text(d => d.name)
            .filter(d => d.x0 < width / 2)
            .attr("x", d => d.x1 + 6)
            .attr("text-anchor", "start");

        node.append("title")
            .text(d => `${d.name}\n${d.value}`);
    }, error => { // a failed load only, not an error while drawing
        console.error("Failed to load data: ", error);
        ChartStatus.error(panel, updateChart);
    });
}

export function initSankey() {
    svg = createSvg();
    tooltip = d3.select("#tooltip-sankey");

    // Redraw when a disaster type or the hemisphere changes
    document.querySelectorAll('.disaster-checkbox').forEach(checkbox => {
        checkbox.addEventListener('change', updateChart);
    });
    document.querySelectorAll('input[name="hemisphere"]').forEach(radio => {
        radio.addEventListener('change', updateChart);
    });

    updateChart();
}
