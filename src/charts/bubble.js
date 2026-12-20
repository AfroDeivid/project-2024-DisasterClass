import { DataCache, DataFiles } from "../shared/data.js";
import { DisasterPalette } from "../shared/palette.js";
import { ChartTooltip } from "../shared/tooltip.js";
import { ChartStatus } from "../shared/status.js";

// Bubble chart: one bubble per natural disaster type and year (built by scripts/build_site_data.py).
export function initBubble() {
    const panel = document.getElementById('chart-bubble').closest('.chart-panel');
    ChartStatus.loading(panel);
    // The second handler catches only a failed load, not an error while drawing
    return DataCache.json(DataFiles.bubble).then(
        data => {
            ChartStatus.clear(panel);
            drawBubbleChart(data);
        },
        error => {
            console.error("Failed to load data: ", error);
            ChartStatus.error(panel, initBubble);
        });
}

function drawBubbleChart(data) {
    const margin = {top: 20, right: 30, bottom: 80, left: 80}, // Increased bottom margin
          width = 1000 - margin.left - margin.right,
          height = 600 - margin.top - margin.bottom;

    // Reduced motion: bubbles jump to their new place instead of gliding there
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const duration = ms => reducedMotion ? 0 : ms;

    const svg = d3.select("#chart-bubble")
                  .append("svg")
                  .attr("viewBox", [0, 0, width + margin.left + margin.right, height + margin.top + margin.bottom])
                  .attr("width", width + margin.left + margin.right)
                  .attr("height", height + margin.top + margin.bottom)
                  .attr("role", "img")
                  .attr("aria-label", "Bubble chart with one bubble per natural disaster type for the chosen year: "
                      + "economic damage across, deaths up, bubble size for people affected, both axes on a log scale.")
                  .append("g")
                  .attr("transform", `translate(${margin.left},${margin.top})`);

    // Colours per disaster type, shared with the other charts (src/shared/palette.js)
    const disasterColor = type => DisasterPalette.type(type);

    function parseData(data) {
        const parsedData = [];
        const disasterTypes = new Set();

        data.forEach(disaster => {
            const type = disaster.name;
            disasterTypes.add(type);
            const damageData = disaster["Total Damage, Adjusted ('000 US$)"];
            const affectedData = disaster["Total Affected"];
            const deathsData = disaster["Total Deaths"];

            damageData.forEach((d, i) => {
                parsedData.push({
                    type: type,
                    year: d[0],
                    damage: d[1],               // '000 US$
                    affected: affectedData[i][1],
                    deaths: deathsData[i][1]
                });
            });
        });

        createLegend(disasterTypes);
        return parsedData;
    }

    const parsedData = parseData(data);

    // Log scales cannot show 0: a year with none of a measure is drawn at 1, the start of the axis.
    // Tooltips show the true values.
    const atLeastOne = v => Math.max(1, v);

    const x = d3.scaleLog().range([0, width]).domain([1, d3.max(parsedData, d => d.damage)]);
    const y = d3.scaleLog().range([height, 0]).domain([1, d3.max(parsedData, d => d.deaths)]);
    const z = d3.scaleLog().range([5, 70]).domain([1, d3.max(parsedData, d => d.affected)]);

    const xAxis = d3.axisBottom(x).ticks(10, d3.format(",d")); // Increased number of ticks
    const yAxis = d3.axisLeft(y).ticks(10, d3.format(",d"));

    svg.append("g")
       .attr("class", "x-axis")
       .attr("transform", `translate(0, ${height})`);

    svg.append("g")
       .attr("class", "y-axis");

    svg.append("text")
       .attr("class", "axis-label")
       .attr("text-anchor", "end")
       .attr("x", width - 10) // Adjusted x position for axis label
       .attr("y", height + 60) // Adjusted y position for axis label
       .append("tspan")
       .attr("x", width - 10)
       .attr("dy", "1em")
       .text("Total Economic Damage ('000 US$)");

    svg.append("text")
       .attr("class", "axis-label")
       .attr("text-anchor", "end")
       .attr("transform", "rotate(-90)")
       .attr("y", -60)  // Adjusted y position
       .attr("x", -margin.top)
       .text("Total Deaths");

    const years = [...new Set(parsedData.map(d => d.year))].sort(d3.ascending);
    const firstYear = years[0];
    const lastYear = years[years.length - 1];

    // Add the year text element
    const yearText = svg.append("text")
                        .attr("class", "year-text")
                        .attr("x", width / 2)
                        .attr("y", height / 2)
                        .text(firstYear);

    const tooltip = d3.select("body").append("div")
                      .attr("class", "tooltip chart-tooltip")  // shared tooltip style (style.css)
                      .style("opacity", 0);

    function createLegend(disasterTypes) {
        const legendContent = d3.select("#legend-content");
        disasterTypes.forEach(type => {
            legendContent.append("div")
                         .html(`<span class="legend-color" style="background-color: ${disasterColor(type)}; opacity: 0.8;"></span>${type}`);
        });
    }

    function updateChart(year) {
        const yearData = parsedData.filter(d => d.year === year);

        svg.select(".x-axis")
           .transition()
           .duration(duration(1000)) // Slower transition duration
           .call(xAxis)
           .selectAll("text") // Rotate x-axis labels
           .style("text-anchor", "end")
           .attr("dx", "-0.8em")
           .attr("dy", "0.15em")
           .attr("transform", "rotate(-65)");

        svg.select(".y-axis")
           .transition()
           .duration(duration(1000)) // Slower transition duration
           .call(yAxis);

        const bubbles = svg.selectAll(".bubble")
                           .data(yearData, d => d.type);

        bubbles.enter()
               .append("circle")
               .attr("class", "bubble")
               .attr("cx", d => x(atLeastOne(d.damage)))
               .attr("cy", d => y(atLeastOne(d.deaths)))
               .attr("r", d => z(atLeastOne(d.affected)))
               .style("fill", d => disasterColor(d.type))
               .style("fill-opacity", 0.8) // Make the fill semi-transparent
               .style("stroke", "#000") // Add stroke to the bubbles
               .style("stroke-width", 1) // Set stroke width
               .on("mouseover", (event, d) => {
                   d3.select(event.currentTarget).raise(); // Bring the hovered bubble to the front
                   tooltip.transition()
                          .duration(duration(200))
                          .style("opacity", .9);
                   tooltip.html(ChartTooltip.html({
                       color: disasterColor(d.type),
                       title: d.type,
                       value: ChartTooltip.number(d.deaths),
                       valueLabel: "Total deaths",
                       rows: [
                           ["Economic damage", ChartTooltip.thousandsUsd(d.damage)],
                           ["People affected", ChartTooltip.number(d.affected)],
                       ],
                   }))
                          .style("left", (event.pageX + 10) + "px")
                          .style("top", (event.pageY - 28) + "px");
               })
               .on("mousemove", (event) => {
                   tooltip.style("left", (event.pageX + 10) + "px")
                          .style("top", (event.pageY - 20) + "px");
               })
               .on("mouseout", () => {
                   tooltip.transition()
                          .duration(duration(500))
                          .style("opacity", 0);
               })
               .merge(bubbles)
               .transition()
               .duration(duration(1500)) // Slower transition duration
               .attr("cx", d => x(atLeastOne(d.damage)))
               .attr("cy", d => y(atLeastOne(d.deaths)))
               .attr("r", d => z(atLeastOne(d.affected)))
               .style("fill", d => disasterColor(d.type))
               .style("fill-opacity", 0.8) // Make the fill semi-transparent
               .style("stroke", "#000") // Add stroke to the bubbles
               .style("stroke-width", 1); // Set stroke width

        bubbles.exit().remove();

        // Update the year text
        yearText.text(year);
        d3.select("#bubble-time-note").classed("is-active", year < 2000);
    }

    // The slider follows the years in the data; mark 2000 on it (records before it are less complete)
    const slider = d3.select("#yearSlider")
        .attr("min", firstYear)
        .attr("max", lastYear)
        .property("value", firstYear);
    slider.node().parentElement.style.setProperty('--at', (2000 - firstYear) / (lastYear - firstYear));

    // The icon and the accessible name say what pressing the button will do.
    function setPlayButton(playing) {
        const label = playing ? 'Pause' : 'Play';
        d3.select("#playButton-bubble")
          .attr("title", label)
          .attr("aria-label", label)
          .html(`<i class="fas fa-${playing ? 'pause' : 'play'}" aria-hidden="true"></i>`);
    }

    let currentYear = firstYear;
    let interval;
    let isPlaying = false;

    function animateChart() {
        updateChart(currentYear);
        slider.property("value", currentYear);
        d3.select("#yearLabel").text(currentYear);
        currentYear++;
        if (currentYear > lastYear) {
            clearInterval(interval);
            isPlaying = false;
            setPlayButton(false);
            currentYear = firstYear;  // Reset year to the beginning
        }
    }

    d3.select("#playButton-bubble").on("click", function() {
        if (isPlaying) {
            clearInterval(interval);
        } else {
            if (currentYear > lastYear) {
                currentYear = firstYear; // Reset year if it's past the end
            }
            interval = setInterval(animateChart, 2000); // Set interval for continuous animation
        }
        isPlaying = !isPlaying;
        setPlayButton(isPlaying);
    });

    slider.on("input", function() {
        clearInterval(interval);
        isPlaying = false;
        setPlayButton(false);
        currentYear = +this.value;
        d3.select("#yearLabel").text(currentYear);
        updateChart(currentYear);
    });

    d3.select("#yearLabel").text(currentYear);
    updateChart(currentYear);
}
