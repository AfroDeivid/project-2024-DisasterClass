// The data every chart loads, in one place.
//
// DataFiles: the path of each file the page fetches. A chart takes its paths from here.
// DataCache: each file is fetched and parsed once, then shared by all charts. A failed
//   request is forgotten, so a retry (ChartStatus's "Try again") fetches it again.
// loadEvents(): data/emdat-site.csv, read by the spike map, the choropleth and the bar
//   chart race, with its values already converted: numbers are numbers, and a missing
//   value is null (never 0: an event without a death count is not an event without
//   deaths). The rows are frozen because the charts share them: copy one to change it.

export const DataFiles = {
    events: 'data/emdat-site.csv',     // one row per event and country (scripts/build_site_data.py)
    worldMap: 'data/countries-50m.json',
    bubble: 'data/bubble.json',        // built by scripts/build_site_data.py
    sankey: 'data/sankey.csv',         // built by scripts/build_site_data.py
};

const cache = new Map();

function cached(key, loader) {
    if (!cache.has(key)) {
        cache.set(key, loader().catch(error => { cache.delete(key); throw error; }));
    }
    return cache.get(key);
}

export const DataCache = {
    csv: url => cached(`csv:${url}`, () => d3.csv(url)),
    json: url => cached(`json:${url}`, () => d3.json(url)),
};

// Columns of emdat-site.csv that hold numbers. The others are text: categories,
// names, Yes/No flags, and Placement (E, C, G or a count of admin units).
const NUMBER_COLUMNS = [
    "Latitude",
    "Longitude",
    "Start Year",
    "Start Month",
    "Start Day",
    "Total Deaths",
    "No. Injured",
    "No. Affected",
    "No. Homeless",
    "Total Affected",
    "AID Contribution ('000 US$)",
    "Insured Damage, Adjusted ('000 US$)",
    "Total Damage, Adjusted ('000 US$)",
];

function parseEvent(row) {
    for (const column of NUMBER_COLUMNS) {
        const value = row[column];
        row[column] = value === '' || value === undefined ? null : +value;
    }
    return Object.freeze(row);
}

export function loadEvents() {
    return cached('events', () => d3.csv(DataFiles.events, parseEvent));
}
