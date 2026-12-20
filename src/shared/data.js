// Shared data loader: each file is fetched and parsed once, then shared by all charts.
// The spike map, the choropleth and the bar chart race all read data/emdat-site.csv
// (about 3.8 MB), and the two maps both read data/countries-50m.json.
// Charts must treat the returned rows as read-only (copy a row before changing it).
export const DataCache = (() => {
    const cache = new Map();
    const load = (kind, url, loader) => {
        const key = `${kind}:${url}`;
        if (!cache.has(key)) {
            // Forget a failed request so a later call can retry it.
            cache.set(key, loader(url).catch(error => { cache.delete(key); throw error; }));
        }
        return cache.get(key);
    };
    return {
        csv: url => load('csv', url, d3.csv),
        json: url => load('json', url, d3.json),
    };
})();
