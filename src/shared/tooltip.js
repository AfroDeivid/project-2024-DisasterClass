// One tooltip layout for every chart (styled by .chart-tooltip in style.css):
//
//   [colour key] Title
//   Big value
//   value label
//   detail rows (label: value)
//
// Text from the data is escaped before it is inserted.
export const ChartTooltip = (() => {
    const escape = value => String(value ?? '').replace(/[&<>"']/g, c => (
        { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

    function html({ color, title, value, valueLabel, rows = [] }) {
        const key = color ? `<span class="tt-key" style="background:${escape(color)}"></span>` : '';
        const head = title ? `<div class="tt-head">${key}<span>${escape(title)}</span></div>` : '';
        const main = value !== undefined
            ? `<div class="tt-value">${escape(value)}</div>` + (valueLabel ? `<div class="tt-label">${escape(valueLabel)}</div>` : '')
            : '';
        const details = rows.filter(([, v]) => v !== undefined && v !== null && v !== '')
            .map(([label, v]) => `<div class="tt-row"><span>${escape(label)}</span><span>${escape(v)}</span></div>`).join('');
        return head + main + (details ? `<div class="tt-rows">${details}</div>` : '');
    }

    // Numbers: thousands separators; money given in '000 US$ shown with units.
    const number = d3.format(',');
    function thousandsUsd(valueInThousands) {
        const v = +valueInThousands * 1000;
        if (!isFinite(v)) return '';
        if (v >= 1e9) return `US$ ${d3.format(',.1f')(v / 1e9)} billion`;
        if (v >= 1e6) return `US$ ${d3.format(',.1f')(v / 1e6)} million`;
        return `US$ ${number(Math.round(v))}`;
    }

    return { html, escape, number, thousandsUsd };
})();
