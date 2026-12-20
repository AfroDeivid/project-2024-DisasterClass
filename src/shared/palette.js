// One colour system for every chart: a disaster keeps the same colour everywhere.
//
// - Natural subgroups take a hue tied to their meaning (water blue, air teal, heat amber,
//   earth brown, life green); each disaster type takes a shade of its subgroup's hue.
// - Technological subgroups are muted slate greys, so natural disasters lead.
// - Continents (bar chart race, "Countries") use hues no subgroup uses.
//
// The hexes were searched and checked for colour-vision deficiency (protanopia and
// deuteranopia, OKLab distance); every pair stays clearly apart for colour-blind readers.
// Maps and bubble charts show many colours side by side, so legends, labels and the spike
// map's click-to-highlight legend back colour up. Change hexes here only, then re-check them.
export const DisasterPalette = (() => {
    const subgroups = {
        'Hydrological': '#4071d5',
        'Meteorological': '#6dc5c5',
        'Climatological': '#b37602',
        'Geophysical': '#9a4717',
        'Biological': '#5fc45e',
        'Extra-terrestrial': '#8059bb',
        'Industrial accident': '#414758',
        'Transport': '#8a8f95',
        'Miscellaneous accident': '#5f6b7b',
    };

    // Display order for legends: natural first, then technological.
    const subgroupOrder = Object.keys(subgroups);

    // Disaster types: the main type of a subgroup takes the subgroup colour, a second type a shade of it.
    const types = {
        'Flood': subgroups['Hydrological'],
        'Mass movement (wet)': '#8aa8f0',
        'Storm': subgroups['Meteorological'],
        'Extreme temperature': '#02906a', // sea-green teal: kept clearly apart from Flood blue and Storm teal
        'Fog': '#a9dcdc',
        'Drought': subgroups['Climatological'],
        'Wildfire': '#e1a246',
        'Glacial lake outburst flood': '#7a5000',
        'Earthquake': subgroups['Geophysical'],
        'Volcanic activity': '#721c00',
        'Mass movement (dry)': '#c97b4f',
        'Epidemic': subgroups['Biological'],
        'Infestation': '#2f8a34',
        'Animal incident': '#9fdc8f',
        'Impact': subgroups['Extra-terrestrial'],
    };

    const regions = {
        'Africa': '#e56243',
        'Americas': '#9d1135',
        'Asia': '#f389e6',
        'Europe': '#5b2c9b',
        'Oceania': '#797eb3',
    };

    const neutral = '#5c5a56'; // non-category marks (e.g. Sankey month nodes)
    const unknown = '#b9b5ad';

    // Sequential ramp (light -> subgroup colour -> dark) for magnitudes, e.g. the choropleth.
    // Starts at a light tint with visible hue, so even small values never read as "0%" grey.
    function ramp(base) {
        const tint = d3.interpolateLab('#ffffff', base)(0.22);
        const dark = d3.interpolateLab(base, '#141414')(0.55);
        const interpolate = d3.piecewise(d3.interpolateLab, [tint, base, dark]);
        return t => interpolate(Math.max(0, Math.min(1, t)));
    }

    // Single-hue ramp for magnitudes that are not tied to a disaster category (aid view).
    const neutralRamp = t => d3.interpolatePurples(0.18 + 0.82 * Math.max(0, Math.min(1, t)));

    return {
        subgroup: name => subgroups[name] || unknown,
        type: name => types[name] || unknown,
        region: name => regions[name] || unknown,
        subgroupOrder,
        neutral,
        ramp: name => ramp(subgroups[name] || unknown),
        neutralRamp,
    };
})();
