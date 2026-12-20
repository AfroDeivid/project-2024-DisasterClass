import { DataCache } from "../shared/data.js";
import { DisasterPalette } from "../shared/palette.js";
import { ChartTooltip } from "../shared/tooltip.js";
import { ChartStatus } from "../shared/status.js";

// How an event's position was found (Placement, from scripts/place_events.py)
function placementLabel(placement) {
    if (placement === 'E') return "EM-DAT coordinates";
    if (placement === 'C') return "EM-DAT coordinates, corrected (a flipped or swapped value)";
    if (placement === 'G') return "found from the place name";
    if (placement === '1') return "centre of the affected province or district";
    return `approximate: centre of the ${placement} affected provinces or districts`;
}

class SpikeMap {
    constructor(svg_element_id) {
        this.svg_element_id = svg_element_id;
        this.currentMagnitude = 'Total Deaths';
        this.isPlaying = false;
        this.tooltip = d3.select("#tooltip"); 
        this.initialize();
    }

    async initialize() {
        const element = document.getElementById(this.svg_element_id);
        this.data_file = element.getAttribute('csv-path'); // Get the data path from the SVG element
        this.map_file = element.getAttribute('map-path'); // Get the map path from the SVG element

        await this.initSVG();
        await this.loadData();
    }

    async initSVG() {
        return new Promise(resolve => {
            this.svg = d3.select(`#${this.svg_element_id}`)   

            const rect = this.svg.node().getBoundingClientRect();
            this.svg_width = rect.width;
            this.svg_height = rect.height;
            this.svg.attr("viewBox", [0, 0, this.svg_width, this.svg_height]);

            this.projection = d3.geoEqualEarth()
                .fitExtent([[0, 0], [this.svg_width , this.svg_height]], { type: "Sphere" });

            this.path = d3.geoPath(this.projection);

            this.mapGroup = this.svg.append("g").attr("class", "map");
            this.spikesGroup = this.svg.append("g").attr("class", "spikes");

            // Colours per disaster subgroup, shared with the other charts (src/shared/palette.js)
            this.colorScale = DisasterPalette.subgroup;

            this.svg.call(d3.zoom()
                .scaleExtent([1, 7]) // Limit zooming out to 1x and zooming in to #x
                .translateExtent([[0, 0], [this.svg_width, this.svg_height ]]) // Limit panning to the dimensions of the SVG
                .on('zoom', event => this.zoomed(event)));

            // Tap support (see handleTap)
            this.svg
                .on('pointerdown.tap', event => { this.lastPointerType = event.pointerType; })
                .on('click.tap', event => this.handleTap(event));

            // Apply a small translation to move the map slightly to the left
            //this.mapGroup.attr("transform", "translate(-100, 0)");
            //this.spikesGroup.attr("transform", "translate(-100, 0)");
            
            resolve();
        });
    }

    zoomed(event) {
        this.transform = event.transform;
        this.mapGroup.attr('transform', event.transform);
        this.spikesGroup.attr('transform', event.transform);
        this.updateLegendValues(event.transform.k);
    }

    async loadData() {
        const panel = document.getElementById(this.svg_element_id).closest('.chart-panel');
        ChartStatus.loading(panel);
        let mapData, data;
        try {
            [mapData, data] = await Promise.all([
                DataCache.json(this.map_file),
                DataCache.csv(this.data_file)
            ]);
        } catch (error) {
            console.error("Failed to load data: ", error);
            ChartStatus.error(panel, () => this.loadData());
            return;
        }
        ChartStatus.clear(panel);

        this.map = mapData;
        this.updateLocationNote(data);
        this.rawData = data.filter(d => 
            d.Latitude && d.Longitude && // Checks if latitude and longitude exist and are truthy
            d.Latitude.toLowerCase() !== 'none' && d.Longitude.toLowerCase() !== 'none' && // Exclude 'None' values
            !isNaN(parseFloat(d.Latitude)) && !isNaN(parseFloat(d.Longitude)) // Ensure values are not NaN
        );

        this.processData();
        this.setupVisualization();
        this.attachEventListeners();
    }

    processData() {
        this.data = this.rawData
            // Only events with a value for this measure: an empty value is missing data, not zero
            .filter(d => d[this.currentMagnitude] !== '' && !isNaN(+d[this.currentMagnitude]))
            .map(d => this.formatData({ ...d }));  // copy: the rows are shared with other charts
    }

    formatData(d) {
        
        // Default to January 1st if only the year is provided
        const year = +d["Start Year"]; // Always available
        const month = d["Start Month"] ? +d["Start Month"] - 1 : 0; // Subtract 1 because JS months are 0-indexed
        const day = d["Start Day"] ? +d["Start Day"] : 1;
    
        d.date = new Date(year, month, day);
        d.latitude = +d.Latitude;
        d.longitude = +d.Longitude;
        d.magnitude = +d[this.currentMagnitude];  // Dynamic attribute
        d.subgroup = d["Disaster Subgroup"];
        d.type = d["Disaster Type"];
        d.country = d.Country;
        d.placement = d.Placement;
        // Event name if available
        d.name = d["Event Name"] ? d["Event Name"] : "Not available";
        return d;
    }

    setupVisualization() {
        this.sizeScale = d3.scaleSqrt()
            .domain([0, d3.max(this.data, d => d.magnitude)])
            .range([0, 100]);  // Adjust the range as needed

        this.drawMap();
        this.createColorLegend();
        this.createSizeLegend();
        this.updateTimeRange();
    }

    drawMap() {
        const countries = topojson.feature(this.map, this.map.objects.countries).features;
        this.mapGroup.selectAll("path")
            .data(countries)
            .join("path")
            .attr("d", this.path)
            .attr("fill", "#eee")
            .attr("stroke", "#333")
            .attr("stroke-width", 0.5);

        this.drawSpikes(d3.min(this.data, d => d.date));
    }

    drawSpikes(filterDate) {
        const filteredData = this.data.filter(d => d.date <= filterDate);

        this.spikesGroup.selectAll("path")
            .data(filteredData, d => d["DisNo."])  // EM-DAT's unique disaster number: existing spikes are kept, not redrawn
            .join("path")
            .attr("d", d => this.getSpikePath(d))
            .attr("fill", d => this.colorScale(d.subgroup))
            .attr("fill-opacity", 0.5)
            .attr("stroke", d => this.colorScale(d.subgroup))
            .attr("stroke-width", 0.5)
            .attr("transform", d => `translate(${this.projection([d.longitude, d.latitude])})`)
            .attr("opacity", d => this.isHighlighted(d) ? 1 : 0.07)
            .on("mouseover", (event, d) => this.showTooltip(event, d))
            .on("mousemove", (event) => {
                this.tooltip
                    .style("left", (event.pageX + 10) + "px")
                    .style("top", (event.pageY + 10) + "px");
            })
            .on("mouseout", () => this.hideTooltip());
    }

    // Legend click-to-highlight: one subgroup at full strength, the others faded.
    isHighlighted(d) {
        return !this.highlight || d.subgroup === this.highlight;
    }

    toggleHighlight(subgroup) {
        this.highlight = this.highlight === subgroup ? null : subgroup;
        this.spikesGroup.selectAll("path").attr("opacity", d => this.isHighlighted(d) ? 1 : 0.07);
        d3.select('#colorLegend').selectAll('g.legend-entry')
            .attr("opacity", d => !this.highlight || d === this.highlight ? 1 : 0.35)
            .attr("aria-pressed", d => d === this.highlight);
        if (this.highlight) this.hideTooltip();
    }

    showTooltip(event, d) {
        if (!this.isHighlighted(d)) return;
        const select = document.getElementById('magnitudeSelect');
        const isMoney = this.currentMagnitude.includes("US$");
        this.tooltip.html(ChartTooltip.html({
            color: this.colorScale(d.subgroup),
            title: `${d.type} · ${d.country}`,
            value: isMoney ? ChartTooltip.thousandsUsd(d.magnitude) : ChartTooltip.number(d.magnitude),
            valueLabel: select.options[select.selectedIndex].text,
            rows: [
                ["Date", d3.timeFormat("%Y-%m-%d")(d.date)],
                ["Event name", d.name],
                ...(d.placement ? [["Position", placementLabel(d.placement)]] : []),
            ],
        }))
        .style("left", (event.pageX + 10) + "px")  // Slightly offset from cursor
        .style("top", (event.pageY + 10) + "px")
        .style("opacity", 1)  // Make visible
        .style("visibility", "visible");  // Ensure it's visible
    }

    hideTooltip() {
        this.tooltip.style("opacity", 0)
            .style("visibility", "hidden");
    }

    // Touch screens: spikes are too thin to tap, so a tap shows the spike closest to
    // the finger (within about a fingertip), or hides the tooltip if none is close.
    handleTap(event) {
        if (this.lastPointerType !== 'touch' || !this.data) return; // mouse users hover the spikes
        const transform = this.transform || d3.zoomIdentity;
        const [mx, my] = transform.invert(d3.pointer(event, this.svg.node()));
        const reach = 24 / transform.k;
        let best = null, bestDist = reach * reach;
        this.spikesGroup.selectAll("path").each(d => {
            if (!this.isHighlighted(d)) return;
            const [x, y] = this.projection([d.longitude, d.latitude]);
            const top = y - this.sizeScale(d.magnitude);
            const dy = my < top ? top - my : my > y ? my - y : 0; // distance to the spike, base to tip
            const dist = (mx - x) ** 2 + dy ** 2;
            if (dist < bestDist) { bestDist = dist; best = d; }
        });
        if (best) this.showTooltip(event, best); else this.hideTooltip();
    }

    getSpikePath(d,width = 1.5) {
        const height = this.sizeScale(d.magnitude)
        return `M${-width / 2},0L0,${-height}L${width / 2},0`; // A Spike
        //return `M0,0 L0,${-height} L1,${-height} L1,0 Z`; // A rectangle
        //return `M${-width / 2},0 L0,${-height} L${width / 2},0 Z`; // A triangle
    }
    
    createColorLegend() {
        const colorLegendContainer = d3.select('#colorLegend');

        // Remove all existing SVG elements from the legend container before appending new ones
        colorLegendContainer.selectAll('*').remove();
    
        const svg = colorLegendContainer.append('svg');
        // Same order as everywhere else: natural subgroups first, then technological
        const present = new Set(this.data.map(d => d.subgroup));
        const subgroups = DisasterPalette.subgroupOrder.filter(s => present.has(s))
            .concat([...present].filter(s => !DisasterPalette.subgroupOrder.includes(s)));

        // Adding a title to the color legend
        svg.append('text')
            .attr('x', 0)
            .attr('y', 20)
            .style('font-weight', 'bold')
            .text('Disaster Subgroups');

        svg.append('text')
            .attr('class', 'legend-hint')
            .attr('x', 0)
            .attr('y', 38)
            .text('Click a subgroup to highlight it');

        const legend = svg.selectAll('g.legend-entry')
            .data(subgroups)
            .enter()
            .append('g')
            .attr('class', 'legend-entry')
            .attr('transform', (d, i) => `translate(0, ${i * 25 + 52})`)  // Offset to account for title and hint
            .attr('tabindex', 0)
            .attr('role', 'button')
            .attr('aria-pressed', d => d === this.highlight)
            .attr('opacity', d => !this.highlight || d === this.highlight ? 1 : 0.35)
            .on('click', (event, d) => this.toggleHighlight(d))
            .on('keydown', (event, d) => {
                if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); this.toggleHighlight(d); }
            });
    
        legend.append('rect')
            .attr('class', 'legend-hit')
            .attr('x', -4)
            .attr('y', -2)
            .attr('width', 210)
            .attr('height', 24)
            .attr('fill', 'transparent');

        legend.append('rect')
            .attr('width', 20)
            .attr('height', 20)
            .attr('fill', d => this.colorScale(d));
    
        legend.append('text')
            .attr('x', 30)  // Adjusted for better alignment
            .attr('y', 15)  // Center text relative to the rectangle
            .text(d => d);
    }

    createSizeLegend() {
        const sizeLegendContainer = d3.select('#sizeLegend');

        // Remove all existing SVG elements from the legend container before appending new ones
        sizeLegendContainer.selectAll('svg').remove();
        const svg = sizeLegendContainer.append('svg');

        // Conditionally set magnitudes based on the current magnitude context
        if (this.currentMagnitude === 'Total Damage, Adjusted (\'000 US$)') {
            this.sizes = [{magnitude: 50000000}, {magnitude: 100000000}, {magnitude: 200000000}, {magnitude: 300000000}, {magnitude: 500000000}];
        } else if (this.currentMagnitude === 'No. Injured') {
            this.sizes = [{magnitude: 100000}, {magnitude: 500000}, {magnitude: 1000000}, {magnitude: 2000000}, {magnitude: 3000000}];
        } else if (this.currentMagnitude === 'No. Affected') {
            this.sizes = [{magnitude: 10000000}, {magnitude: 50000000}, {magnitude: 100000000}, {magnitude: 300000000}, {magnitude: 500000000}];
        } else if (this.currentMagnitude === 'Total Affected') {
            this.sizes = [{magnitude: 10000000}, {magnitude: 50000000}, {magnitude: 100000000}, {magnitude: 300000000}, {magnitude: 500000000}];
        } else {
            // Default or other categories might have a different scale
            this.sizes = [{magnitude: 500000}, {magnitude: 1000000}, {magnitude: 2000000}, {magnitude: 3000000}, {magnitude: 5000000}];
        }


        const d3Formatter = d3.format(".1s");
        function formatNumberD3(num) {
            return d3Formatter(num).replace('G', 'B'); // Replace 'G' with 'B' for billions
        }
    
        const spikeWidth = 10; // Width of the spike, adjust as needed
        const spacing = 45; // Horizontal spacing between spikes, adjust as needed
    
        // Generate a legend entry for each size
        const legend = svg.selectAll('g.legend-entry')
            .data(this.sizes)
            .enter()
            .append('g')
            .attr('class', 'legend-entry')
            .attr('transform', (d, i) => `translate(${i * spacing}, 20)`); // Horizontal positioning
    
        // Append the spike path for each legend entry
        legend.append('path')  
            .attr('fill', 'red')
            .attr("d", d => this.getSpikePath({magnitude: d.magnitude}, spikeWidth))  // Ensure getSpikePath is adjusted to use the width
            .attr('transform', 'translate(10,0)'); // Adjust translation if necessary
    
        // Append text below each spike
        legend.append('text')
            .attr('x', 4 +  spikeWidth / 2) // Center text under the spike
            .attr('y', 20) // Vertical position below the spike
            .attr('text-anchor', 'middle') // Center text horizontally
            .text(d => formatNumberD3(d.magnitude));
    }

    updateLegendValues(scale) {
        const d3Formatter = d3.format(".1s");

        function formatNumberD3(num) {
            return d3Formatter(num).replace('G', 'B'); // Replace 'G' with 'B' for billions
        }

        const legend = d3.select('#sizeLegend').selectAll('text')
            .data(this.sizes)
            .text(d => formatNumberD3(d.magnitude / scale));
    }    
    
    startAnimation() {
        const slider = document.getElementById('timeSlider');
        const maxDate = new Date(parseInt(slider.max));
        this.isPlaying = true;
        const interval = setInterval(() => {
            let currentDate = new Date(parseInt(slider.value));
            currentDate.setFullYear(currentDate.getFullYear() + 1); // increment year
            if (currentDate > maxDate || !this.isPlaying) {
                clearInterval(interval);
                this.isPlaying = false;
                this.setPlayButton(false);
            } else {
                slider.value = currentDate.getTime();
                this.updateCurrentYearLabel(currentDate.getFullYear());
                this.drawSpikes(currentDate);
            }
        }, 100); // miliseconds per year
    }

    togglePlayPause() {
        if (this.isPlaying) {
            this.isPlaying = false;
            this.setPlayButton(false);
        } else {
            this.startAnimation();
            this.setPlayButton(true);
        }
    }

    // The icon and the accessible name say what pressing the button will do.
    setPlayButton(playing) {
        const playButton = document.getElementById('playButton');
        const label = playing ? 'Pause' : 'Play';
        playButton.innerHTML = `<i class="fas fa-${playing ? 'pause' : 'play'}" aria-hidden="true"></i>`;
        playButton.title = label;
        playButton.setAttribute('aria-label', label);
    }

    updateTimeRange() {
        const [minDate, maxDate] = d3.extent(this.data, d => d.date);
        const slider = document.getElementById('timeSlider');
        slider.min = minDate.getTime();
        slider.max = maxDate.getTime();
        slider.value = minDate.getTime();  // Initialize slider at the start date
        slider.step = 365.25 * 24 * 60 * 60 * 1000; // Step by one year

        // Mark the year 2000 on the slider: EM-DAT records before it are less complete
        const at = (new Date(2000, 0, 1) - minDate) / (maxDate - minDate);
        slider.parentElement.style.setProperty('--at', Math.max(0, Math.min(1, at)));

        this.updateCurrentYearLabel(minDate.getFullYear());
        this.updateMeasureNote(maxDate.getFullYear());
    }

    // Not every event has a position, so the map leaves some out. EM-DAT gives exact
    // coordinates for few events; the others were geocoded from their place names or, for
    // natural disasters since 2000, placed at the centre of the provinces EM-DAT lists
    // (scripts/place_events.py). Say how much of the total the map holds.
    updateLocationNote(rows) {
        const located = d => d.Latitude !== '' && d.Longitude !== ''
            && !isNaN(parseFloat(d.Latitude)) && !isNaN(parseFloat(d.Longitude));
        const percent = x => `${Math.round(x * 100)}%`;
        const placed = rows.filter(located);
        const share = column => d3.sum(placed, d => +d[column] || 0) / d3.sum(rows, d => +d[column] || 0);

        const note = document.getElementById('spike-location-note');
        note.textContent = `The map shows ${percent(placed.length / rows.length)} of the disasters `
            + `(${ChartTooltip.number(placed.length)} of ${ChartTooltip.number(rows.length)}): those with a position. `
            + `Natural disasters since 2000 sit at the centre of the provinces EM-DAT lists for them; `
            + `older, technological and epidemic events often have none and are missing. `
            + `The map holds ${percent(share("Total Affected"))} of all people affected `
            + `and ${percent(share("Total Deaths"))} of all deaths.`;
        note.hidden = false;
    }

    // A measure can stop before the rest of the data (inflation-adjusted damage ends in
    // 2022): the timeline then ends at its last year, and a note under the map says so.
    updateMeasureNote(lastYear) {
        const dataEnd = d3.max(this.rawData, d => +d["Start Year"]);
        const note = document.getElementById('spike-measure-note');
        const label = document.getElementById('magnitudeSelect').selectedOptions[0].textContent;
        note.textContent = `${label}: this EM-DAT export has no figures after ${lastYear}, so the timeline ends there.`;
        note.hidden = lastYear >= dataEnd;
    }

    updateCurrentYearLabel(year) {
        document.getElementById('currentYear').textContent = year;
        // The slider's value is a timestamp: give screen readers the year instead
        document.getElementById('timeSlider').setAttribute('aria-valuetext', year);
        document.getElementById('spike-time-note').classList.toggle('is-active', year < 2000);
    }

    attachEventListeners() {
        const playButton = document.getElementById('playButton');
        const timeSlider = document.getElementById('timeSlider');
        const magnitudeSelect = document.getElementById('magnitudeSelect'); 

        playButton.addEventListener('click', () => this.togglePlayPause());
        timeSlider.addEventListener('input', e => this.handleSliderInput(e));
        magnitudeSelect.addEventListener('change', e => this.handleMagnitudeChange(e)); 
    }

    handleSliderInput(e) {
        const selectedDate = new Date(parseInt(e.target.value));
        this.updateCurrentYearLabel(selectedDate.getFullYear());
        this.drawSpikes(selectedDate);
        this.isPlaying = false;
        this.setPlayButton(false);
    }

    handleMagnitudeChange(e) {
        this.currentMagnitude = e.target.value;

        // Clear existing spikes or other related visual elements
        this.spikesGroup.selectAll("*").remove();

        // Reprocess data with the new magnitude attribute
        this.processData();
        this.setupVisualization();  // Setup visualization recalculates scales and redraws all elements
        if (this.isPlaying) {
            this.togglePlayPause();  // Pause the animation if it is running
        }
    }
    
}

export function initSpikeMap() {
    new SpikeMap('spike_map');
}

