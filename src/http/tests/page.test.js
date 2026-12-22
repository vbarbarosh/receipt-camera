// What the page promises to everyone who opens it, read from its own files.
const assert = require('node:assert/strict');
const cli = require('@vbarbarosh/node-helpers/src/cli');
const fs = require('node:fs');
const fs_path_join = require('@vbarbarosh/node-helpers/src/fs_path_join');
const fs_read_buffer = require('@vbarbarosh/node-helpers/src/fs_read_buffer');
const fs_read_json = require('@vbarbarosh/node-helpers/src/fs_read_json');
const fs_read_utf8 = require('@vbarbarosh/node-helpers/src/fs_read_utf8');
const os = require('node:os');
const page_version_read = require('../page_version_read');

const PUBLIC_DIR = fs_path_join(__dirname, '../public');

cli(main);

async function main()
{
    const html = await fs_read_utf8(fs_path_join(PUBLIC_DIR, 'index.html'));
    const css = await fs_read_utf8(fs_path_join(PUBLIC_DIR, 'style.css'));
    keyboard_check(html);
    contrast_check(css);
    spoken_check(html);
    theme_icon_check(css);
    await icons_check(html);
    await version_check();
    console.log('Passed: the page keeps its promises');
}

// What a tap starts, a key starts too, and a screen reader names it.
function keyboard_check(html)
{
    assert.match(html, /<button id="take" [^]*?Take picture[^]*?<\/button>/);
    assert.match(html, /<button id="next_tap" [^]*?next receipt[^]*?<\/button>/);
}

// A screen reader says what became of a photo, unasked.
function spoken_check(html)
{
    assert.match(html, /<div id="status" role="status">/);
    assert.match(html, /<ul id="refused" aria-live="polite">/);
}

// The switch shows the theme that is on: the sun in light, the moon in dark.
function theme_icon_check(css)
{
    assert.match(css, /:root\[data-theme="light"\] \.icon-sun \{\n    display: block;/);
    assert.match(css, /:root\[data-theme="dark"\] \.icon-moon \{\n    display: block;/);
}

// A tab and a home screen find their icon, in the size it is said to have.
async function icons_check(html)
{
    const linked = [...html.matchAll(/<link rel="(?:apple-touch-)?icon" href="([^"]+)"/g)].map(v => v[1]);
    assert.deepEqual(linked, ['favicon.ico', 'icon.svg', 'apple-touch-icon.png']);
    const {icons} = await fs_read_json(fs_path_join(PUBLIC_DIR, 'manifest.webmanifest'));
    const sizes_by_name = {'apple-touch-icon.png': '180x180'};
    for (const icon of icons.filter(v => v.type === 'image/png')) {
        sizes_by_name[icon.src] = icon.sizes;
    }
    for (const [name, sizes] of Object.entries(sizes_by_name)) {
        // A PNG has its width and height at these two places.
        const png = await fs_read_buffer(fs_path_join(PUBLIC_DIR, name));
        assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, sizes, name);
    }
}

// A changed file is a new version; an app built beside the page is not.
async function version_check()
{
    const dir = fs.mkdtempSync(fs_path_join(os.tmpdir(), 'receipt-page-test-'));
    try {
        file_write(dir, 'app.js', new Date(2026, 11, 21, 13, 5, 10));
        file_write(dir, 'style.css', new Date(2026, 11, 21, 13, 5, 9));
        file_write(dir, 'receipt-camera.apk', new Date(2026, 11, 21, 14, 0, 0));
        assert.equal(await page_version_read(dir), '2026/12/21 13:05:10');
        file_write(dir, 'style.css', new Date(2026, 11, 22, 9, 30, 0));
        assert.equal(await page_version_read(dir), '2026/12/22 09:30:00');
    }
    finally {
        fs.rmSync(dir, {recursive: true, force: true});
    }
}

function file_write(dir, name, changed_at)
{
    fs.writeFileSync(fs_path_join(dir, name), name);
    fs.utimesSync(fs_path_join(dir, name), changed_at, changed_at);
}

// White on the button's blue, in both themes: 4.5 to 1 or more (WCAG 1.4.3).
function contrast_check(css)
{
    const light = colors_from_css(css, ':root');
    const dark = {...light, ...colors_from_css(css, ':root[data-theme="dark"]')};
    for (const colors of [light, dark]) {
        const ratio = contrast_ratio_of('#ffffff', colors.accent);
        assert.ok(ratio >= 4.5, `white on ${colors.accent}: ${ratio.toFixed(2)} to 1`);
    }
}

function colors_from_css(css, selector)
{
    const block = css.slice(css.indexOf(`${selector} {`)).split('}')[0];
    return Object.fromEntries([...block.matchAll(/--([a-z-]+): (#[0-9a-f]{6});/g)].map(v => [v[1], v[2]]));
}

function contrast_ratio_of(a, b)
{
    const [low, high] = [luminance_of(a), luminance_of(b)].sort((x, y) => x - y);
    return (high + 0.05)/(low + 0.05);
}

// The relative luminance of WCAG 2.2.
function luminance_of(color)
{
    const [r, g, b] = [1, 3, 5].map(function (offset) {
        const channel = parseInt(color.slice(offset, offset + 2), 16)/255;
        return (channel <= 0.04045) ? channel/12.92 : ((channel + 0.055)/1.055)**2.4;
    });
    return (0.2126*r) + (0.7152*g) + (0.0722*b);
}
