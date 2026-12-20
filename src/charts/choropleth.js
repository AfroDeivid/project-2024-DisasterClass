import { DataCache, DataFiles, loadEvents } from "../shared/data.js";
import { DisasterPalette } from "../shared/palette.js";
import { ChartTooltip } from "../shared/tooltip.js";
import { ChartStatus } from "../shared/status.js";

class World_Map {
    constructor(svg_element_id) {
        this.svg_element_id = svg_element_id;
        this.tooltip = d3.select("#tooltip"); 
        this.filters = [];
        this.currentMetric = 'Declaration'; // default metric
        this.defaultCategory = 'Declaration'; // default category
        this.defaultDisasterType = 'Meteorological'; // default disaster type
        this.currentViewMode = 'category'; // default view mode
        this.counts = new Map();
        this.initialize();
    }

    async initialize() {
        await this.initSVG();
        await this.loadData(); 
        this.setupEventListeners();
    }

    async initSVG() {
        this.svg = d3.select(`#${this.svg_element_id}`);
        // Draw in the SVG's viewBox coordinates so the map scales with its container.
        const viewBox = this.svg.node().viewBox.baseVal;
        const { width, height } = viewBox && viewBox.width ? viewBox : this.svg.node().getBoundingClientRect();
        this.svg_width = width;
        this.svg_height = height;

        this.mapGroup = this.svg.append("g").attr("class", "map-group");
        this.setupProjection();
        this.setupZoom();
    }

    setupProjection() {
        this.projection = d3.geoEqualEarth().fitExtent([[0, 0], [this.svg_width , this.svg_height ]], { type: "Sphere" });
        this.path = d3.geoPath(this.projection);
    }

    setupZoom() {
        const zoom = d3.zoom()
            .scaleExtent([1, 8])
            .translateExtent([[0, 0], [this.svg_width, this.svg_height]])
            .on('zoom', (event) => this.mapGroup.attr('transform', event.transform));
        this.svg.call(zoom);
    }

    async loadData() {
        const panel = this.svg.node().closest('.chart-panel');
        if (!this.loaded) ChartStatus.loading(panel);
        let data;
        try {
            data = await loadEvents();
        } catch (error) {
            console.error("Failed to load data: ", error);
            ChartStatus.error(panel, () => this.loadData());
            return;
        }
        this.loaded = true;
        ChartStatus.clear(panel);
        this.processData(data);
    }

    processData(data) {
        this.counts.clear(); // Reset counts for new data processing
    
        data.forEach(row => {
            // A filter keeps only events with a value of at least its threshold:
            // an event without a value for it (null) is not counted as zero
            if (this.filters.every(filter => row[filter.attribute] !== null && row[filter.attribute] >= filter.threshold)) {
                let countryData = this.counts.get(row.Country_json) || { total: 0, count: 0 };
    
                countryData.total += 1; // Always increment total for each valid row
    
                // Check what we're counting based on the mode
                if ((this.currentViewMode === 'category' && row[this.currentMetric] === 'Yes') ||
                    (this.currentViewMode === 'disasterType' && row["Disaster Subgroup"] === this.currentMetric)) {
                    countryData.count += 1;
                }
    
                this.counts.set(row.Country_json, countryData);
            }
        });
    
        // Calculate percentages for visualization
        this.dataMap = new Map(Array.from(this.counts, ([key, { total, count }]) => 
            [key, ((count / total) * 100).toFixed(2)]));
    
        this.fetchMapAndDraw();
    }
    
    async fetchMapAndDraw() {
        try {
            const mapData = await DataCache.json(DataFiles.worldMap);
            this.map = mapData;
            this.drawMap();
        } catch (error) {
            console.error("Failed to load map data: ", error);
        }
    }

    drawMap() {
        this.mapGroup.selectAll("path").remove();  // Clear existing paths
        const countries = topojson.feature(this.map, this.map.objects.countries).features;
        const colorScale = this.getColorScale();
        this.colorScale = colorScale;

        // Country paths
        this.mapGroup.selectAll("path")
            .data(countries)
            .enter().append("path")
            .attr("d", this.path)
            .attr("fill", d => this.getCountryColor(d, colorScale))
            .attr("stroke", "#fff")
            .attr("stroke-width", 0.5)
            .on("mouseover", (event, d) => this.onMouseOver(event, d))
            .on("mouseout", event => this.onMouseOut(event));

        this.createLegend(colorScale);
    }

    getColorScale() {
        const maxPercentage = d3.max(Array.from(this.dataMap.values(), value => +value));  // Ensure values are numbers
        
        // Subgroup view: a light-to-dark ramp in that subgroup's colour (shared palette, src/shared/palette.js).
        // Aid view: one neutral single-hue ramp, since it shows "how much", not a disaster category.
        if (this.currentViewMode === 'disasterType') {
            return d3.scaleSequentialLog(DisasterPalette.ramp(this.currentMetric)).domain([1, maxPercentage]);
        } else {
            return d3.scaleSequentialLog(DisasterPalette.neutralRamp).domain([1, maxPercentage]);
        }

    }
       

    getCountryColor(d, colorScale) {
        const percentage = this.dataMap.get(d.properties.name);
        if (percentage === undefined) {
            return "url(#nodata-hatch)"; // No information available: hatched, so it never reads as a value
        } else if (+percentage === 0) {
            return "#ccc"; // Percentage is zero
        } else {
            return colorScale(percentage); // Color based on percentage
        }
    }

    onMouseOver(event, d) {
        const countryName = d.properties.name;
        const percentage = this.dataMap.get(countryName);
        const countryData = this.counts.get(countryName);
        const totalDisasters = countryData ? countryData.total : 'No data';
    
        d3.select(event.currentTarget)
            .attr("stroke", "#f00")
            .attr("stroke-width", 1.5);
    
        const selectId = this.currentViewMode === 'category' ? 'categorySelect' : 'disasterTypeSelect';
        const select = document.getElementById(selectId);
        this.tooltip
            .html(ChartTooltip.html({
                color: percentage === undefined ? null : this.getCountryColor(d, this.colorScale),
                title: countryName,
                value: percentage !== undefined ? `${percentage}%` : "No data",
                valueLabel: select.options[select.selectedIndex].text,
                rows: [["Total disasters", totalDisasters]],
            }))
        .style("left", (event.pageX + 10) + "px")
        .style("top", (event.pageY + 10) + "px")
        .style("opacity", 1)
        .style("visibility", "visible");
    }

    onMouseOut(event) {
        // Revert the stroke changes
        d3.select(event.currentTarget)
            .attr("stroke", "#fff")
            .attr("stroke-width", 0.5);

        // Hide the tooltip
        this.tooltip
        .style("opacity", 0)
        .style("visibility", "hidden");
    }

    createLegend(colorScale) {
        // Clear existing legend
        this.svg.selectAll(".legend").remove();
        this.svg.selectAll("defs").remove(); // Remove existing defs to clear old gradients

        // Dynamically set the width based on SVG width
        const legendWidth = Math.min(400, this.svg_width * 0.4); // Legend width is at most 50% of the SVG width
        const legendHeight = 10;
        const legendPadding = 18;

        const maxPercentage = d3.max(Array.from(this.dataMap.values(), value => +value));  // Ensure values are numbers
    
        // Logarithmic space function
        function logspace(start, end, num) {
            const scale = (Math.log(end) - Math.log(start)) / (num - 1);
            return Array.from({ length: num }, (_, i) => Math.exp(Math.log(start) + (i * scale)));
        }
    
        // Setup the SVG gradient for the legend
        const defs = this.svg.append("defs");

        // Hatch pattern for countries without data (see getCountryColor)
        const hatch = defs.append("pattern")
            .attr("id", "nodata-hatch")
            .attr("patternUnits", "userSpaceOnUse")
            .attr("width", 5)
            .attr("height", 5)
            .attr("patternTransform", "rotate(45)");
        hatch.append("rect").attr("width", 5).attr("height", 5).attr("fill", "#f4f4f4");
        hatch.append("line").attr("x1", 0).attr("y1", 0).attr("x2", 0).attr("y2", 5)
            .attr("stroke", "#b0b0b0").attr("stroke-width", 1.5);
        const gradient = defs.append("linearGradient")
            .attr("id", "legend-gradient")
            .attr("x1", "0%")
            .attr("x2", "100%")
            .attr("y1", "0%")
            .attr("y2", "0%");
        
        // Create the gradient stops based on the color scale
        const range = logspace(1, maxPercentage, 10);
        range.forEach((value, index) => {
            gradient.append("stop")
                .attr("offset", `${(index / (range.length - 1)) * 100}%`)
                .attr("stop-color", colorScale(value));  
        });

        const legend = this.svg.append("g")
            .attr("class", "legend")
            .attr("transform", `translate(${this.svg_width - legendWidth -15}, ${this.svg_height - legendHeight - 20})`);

        // Keys for the two special fills, left of the colour bar
        const keysWidth = 130;
        const keys = [
            { label: "No data", fill: "url(#nodata-hatch)", x: -keysWidth },
            { label: "0%", fill: "#ccc", x: -keysWidth + 74 },
        ];

        // Append a background rectangle to the legend
        legend.append("rect")
            .attr("class", "legend-background")
            .attr("x", -legendPadding - keysWidth)
            .attr("y", -legendPadding)
            .attr("width", legendWidth + 2 * legendPadding + keysWidth)
            .attr("height", legendHeight + 2 * legendPadding)
            .attr("rx", 5) // Rounded corners
            .attr("ry", 5) // Rounded corners
            .style("fill", "#fff")
            .style("opacity", 0.7);

        keys.forEach(key => {
            legend.append("rect")
                .attr("x", key.x)
                .attr("y", 0)
                .attr("width", 14)
                .attr("height", legendHeight)
                .attr("stroke", "#999")
                .attr("stroke-width", 0.5)
                .style("fill", key.fill);
            legend.append("text")
                .attr("x", key.x + 19)
                .attr("y", legendHeight / 2)
                .attr("dy", "0.35em")
                .style("font-size", "11px")
                .text(key.label);
        });

        // Append the legend bar
        legend.append("rect")
            .attr("x", 0)
            .attr("y", 0)
            .attr("width", legendWidth)
            .attr("height", legendHeight)
            .style("fill", "url(#legend-gradient)");

        // Create the title for the legend
        legend.append("text")
            .attr("class", "legend-title")
            .attr("x", legendWidth / 2 ) // Center the title
            .attr("y", -5) // Position above the color bar
            .attr("text-anchor", "middle") // Center the text horizontally
            .style("font-size", "12px")
            .style("font-weight", "bold")
            .text(`${this.currentMetric} (%)`); // Text of the title
    
        const x = d3.scaleLog()
            .domain([1, maxPercentage])
            .range([0, legendWidth]);
    
        const xAxis = d3.axisBottom(x)
            .tickValues(logspace(1, maxPercentage, 10))
            .tickFormat(d3.format(".0f"));
    
        legend.append("g")
            .attr("transform", `translate(0, ${legendHeight})`)
            .call(xAxis)
            .select(".domain").remove();
    }

    updateVisualization() {
        this.loadData();
    }

    setupEventListeners() {
        const viewModeSelector = document.getElementById('viewMode');
        const categorySelector = document.getElementById('categorySelect');
        const disasterTypeSelector = document.getElementById('disasterTypeSelect');
        
        // Handles changes in the view mode
        viewModeSelector.addEventListener('change', (event) => {
            this.currentViewMode = event.target.value;
            // Set current metric according to the current dropdown value
            if (this.currentViewMode === 'category') {
                this.currentMetric = categorySelector.value;
            } else {
                this.currentMetric = disasterTypeSelector.value;
            }
            toggleDropdowns(); // Toggle dropdown visibility based on selected view mode
            this.updateVisualization();
        });

        categorySelector.addEventListener('change', (event) => {
            if (this.currentViewMode === 'category') {
                this.currentMetric  = event.target.value;
            }
            this.updateVisualization();
        });

        disasterTypeSelector.addEventListener('change', (event) => {
            if (this.currentViewMode === 'disasterType') {
                this.currentMetric  = event.target.value;
            }
            this.updateVisualization();
        });
    }
}

function setupEventListeners(map) {
    document.getElementById('categorySelect').addEventListener('change', function() {
        if (map.currentViewMode === 'category') {
            map.currentMetric = this.value;
            map.updateVisualization();
        }
    });

    document.getElementById('disasterTypeSelect').addEventListener('change', function() {
        if (map.currentViewMode === 'disasterType') {
            map.currentMetric = this.value;
            map.updateVisualization();
        }
    });

    document.getElementById('addFilterBtn').addEventListener('click', function() {
        addFilter(map);
    });
}

function addFilter(map) {
    const template = document.getElementById('filterTemplate').content.firstElementChild.cloneNode(true);
    const container = document.getElementById('filters');
    container.appendChild(template);

    template.querySelector('.removeFilter').addEventListener('click', function() {
        this.closest('div').remove();
        updateFilters(map);
    });

    template.querySelector('.attributeSelect').addEventListener('change', function() {
        updateFilters(map);
    });

    template.querySelector('.thresholdInput').addEventListener('input', function() {
        updateFilters(map);
    });
}

function updateFilters(map) {
    const filterDivs = document.querySelectorAll('#filters > div');
    map.filters = Array.from(filterDivs).map(filterDiv => {
        return {
            attribute: filterDiv.querySelector('.attributeSelect').value,
            threshold: parseInt(filterDiv.querySelector('.thresholdInput').value, 10) || 0
        };
    });
    map.updateVisualization();
}

function toggleDropdowns() {
    const viewMode = document.getElementById('viewMode').value;
    const categoryDiv = document.getElementById('categorySelection');
    const disasterTypeDiv = document.getElementById('disasterTypeSelection');

    if (viewMode === 'category') {
        categoryDiv.style.display = 'block';
        disasterTypeDiv.style.display = 'none';
    } else {
        categoryDiv.style.display = 'none';
        disasterTypeDiv.style.display = 'block';
    }
}

export function initChoropleth() {
    const map = new World_Map('choropleth_map');
    setupEventListeners(map);
}


