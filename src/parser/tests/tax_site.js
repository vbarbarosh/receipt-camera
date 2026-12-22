// Loaded into the parser with --require by photos.test.js: answers for the tax
// service's site, so that a test connects to nothing. Every address asked for
// goes to the file TAX_SITE_LOG names.
const fs = require('fs');

const LINES_BY_URL = {
    'https://sift-mev.sfs.md/receipt/BAKERY': ['BRUTARIE S.R.L.', '', 'mun. Chisinau', 'COD FISCAL: 100200301', ['TOTAL', '18.00'], ['DATA 21.12.2026', 'ORA 14:10:00']],
};

globalThis.fetch = tax_site_fetch;

async function tax_site_fetch(url)
{
    fs.appendFileSync(process.env.TAX_SITE_LOG, `${url}\n`);
    const lines = LINES_BY_URL[url];
    if (lines === undefined) {
        return new Response('maintenance', {status: 503});
    }
    const data = JSON.stringify({serverMemo: {data: {receipt: lines}}}).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    return new Response(`<div wire:initial-data="${data}"></div>`);
}
