// Loaded into the parser with --require by photos.test.js: answers for the tax
// service's site, so that a test connects to nothing. Every address asked for
// goes to the file TAX_SITE_LOG names. SILENT takes the request and never
// answers; whoever asks waits a moment for it here, not the parser's seconds.
// With TAX_SITE_DOWN set the whole site is out of order.
const fs = require('fs');

const LINES_BY_URL = {
    'https://sift-mev.sfs.md/receipt/GUEST1': ['CAFE EXEMPLU S.R.L.', '', 'mun. Chisinau', 'COD FISCAL: 100200300', ['TOTAL', '25.00'], ['DATA 21.12.2026', 'ORA 13:05:10']],
    'https://sift-mev.sfs.md/receipt/GUEST2': ['CAFE EXEMPLU S.R.L.', '', 'mun. Chisinau', 'COD FISCAL: 100200300', ['TOTAL', '25.40'], ['DATA 21.12.2026', 'ORA 13:05:48']],
    'https://sift-mev.sfs.md/receipt/KIOSK': ['CHIOSC EXEMPLU S.R.L.', '', 'mun. Chisinau', 'COD FISCAL: 100200302', ['TOTAL', '45.20'], ['DATA 21.12.2026', 'ORA 13:05:10']],
    'https://sift-mev.sfs.md/receipt/BAKERY': ['Î.C.S. BRUTĂRIE S.R.L.', '', 'mun. Chisinau', 'COD FISCAL: 100200301', ['TOTAL', '18.00'], ['DATA 21.12.2026', 'ORA 14:10:00']],
};

const signal_timeout = AbortSignal.timeout;

AbortSignal.timeout = tax_site_timeout;
globalThis.fetch = tax_site_fetch;

function tax_site_timeout()
{
    return signal_timeout.call(AbortSignal, 50);
}

async function tax_site_fetch(url, options)
{
    fs.appendFileSync(process.env.TAX_SITE_LOG, `${url}\n`);
    if (!(options.signal instanceof AbortSignal)) {
        throw new Error('asked without a time limit');
    }
    if (url.endsWith('/SILENT')) {
        await new Promise(v => options.signal.addEventListener('abort', v));
        throw options.signal.reason;
    }
    if (process.env.TAX_SITE_DOWN) {
        return new Response('maintenance', {status: 503});
    }
    const lines = LINES_BY_URL[url];
    if (lines === undefined) {
        return new Response('<p>No such receipt</p>');
    }
    const data = JSON.stringify({serverMemo: {data: {receipt: lines}}}).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    return new Response(`<div wire:initial-data="${data}"></div>`);
}
