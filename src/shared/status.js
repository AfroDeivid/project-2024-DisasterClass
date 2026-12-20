// Loading and error messages over a chart panel while its data loads.
//
//   ChartStatus.loading(panel)          "Loading data…"
//   ChartStatus.error(panel, retry)     error message with a "Try again" button that calls retry()
//   ChartStatus.clear(panel)            remove the message
//
// The panel is positioned only while a message shows (.has-status), because the chart
// tooltips inside some panels are placed in page coordinates.
const show = (panel, { text, role, retry }) => {
    ChartStatus.clear(panel);
    const box = document.createElement('div');
    box.className = 'chart-status';
    box.setAttribute('role', role);
    const message = document.createElement('p');
    message.textContent = text;
    box.append(message);
    if (retry) {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = 'Try again';
        button.addEventListener('click', retry);
        box.append(button);
    }
    panel.classList.add('has-status');
    panel.append(box);
};

export const ChartStatus = {
    loading(panel) {
        show(panel, { text: 'Loading data…', role: 'status' });
    },
    error(panel, retry) {
        show(panel, { text: 'The data could not be loaded. Check your connection, then try again.', role: 'alert', retry });
    },
    clear(panel) {
        panel.querySelector(':scope > .chart-status')?.remove();
        panel.classList.remove('has-status');
    },
};
