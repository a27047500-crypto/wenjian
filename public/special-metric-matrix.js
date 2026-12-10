// Shared count scale and renderer for the two file dashboards.
function renderFileMetricMatrix(value, description, unitLabel, escapeLabel, { showScale = true } = {}) {
    const cells = 100;
    const hasData = Number.isSafeInteger(value) && value >= 0;
    const quantity = hasData ? value : 0;
    let perCell = 1;
    if (quantity > cells) {
        const minimum = quantity / cells;
        const magnitude = 10 ** Math.floor(Math.log10(minimum));
        perCell = [1, 2, 5, 10].map(step => step * magnitude).find(step => step >= minimum);
    }
    const whole = Math.floor(quantity / perCell);
    const remainder = quantity % perCell;
    const scale = `每格 ${perCell} ${unitLabel}`;
    const tail = remainder ? `末格 ${remainder} ${unitLabel}` : '';
    const label = hasData ? [description, scale, tail].filter(Boolean).join('，') : '暂无数据';
    const squares = Array.from({length:cells}, (_, index) => {
        if (index < whole) {
            const shade = 1 + Math.floor(3 * index / whole);
            return `<i data-shade="${shade}"></i>`;
        }
        if (index === whole && remainder) {
            return `<i class="overview-square-remainder" style="--square-fill:${100 * remainder / perCell}%"></i>`;
        }
        return '<i></i>';
    }).join('');
    const legend = showScale && perCell > 1 ? `<small class="overview-matrix-key" aria-hidden="true"><span>${escapeLabel(scale)}</span>${tail ? `<span>${escapeLabel(tail)}</span>` : ''}</small>` : '';
    return `<span class="overview-square-plot" role="img" aria-label="${escapeLabel(label)}" title="${escapeLabel(showScale ? label : description)}">${squares}</span>${legend}`;
}
