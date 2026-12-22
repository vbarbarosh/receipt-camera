// What the page promises to everyone who opens it, read from its own files.
const assert = require('node:assert/strict');
const cli = require('@vbarbarosh/node-helpers/src/cli');
const fs_path_join = require('@vbarbarosh/node-helpers/src/fs_path_join');
const fs_read_utf8 = require('@vbarbarosh/node-helpers/src/fs_read_utf8');

const public_dir = fs_path_join(__dirname, '../public');

cli(main);

async function main()
{
    const html = await fs_read_utf8(fs_path_join(public_dir, 'index.html'));
    const css = await fs_read_utf8(fs_path_join(public_dir, 'style.css'));
    keyboard_check(html);
    contrast_check(css);
    spoken_check(html);
    theme_icon_check(css);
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

// White on the button's blue, in both themes: 4.5 to 1 or more (WCAG 1.4.3).
function contrast_check(css)
{
    const light = css_colors(css, ':root');
    const dark = {...light, ...css_colors(css, ':root[data-theme="dark"]')};
    for (const colors of [light, dark]) {
        const ratio = contrast_ratio('#ffffff', colors.accent);
        assert.ok(ratio >= 4.5, `white on ${colors.accent}: ${ratio.toFixed(2)} to 1`);
    }
}

function css_colors(css, selector)
{
    const block = css.slice(css.indexOf(`${selector} {`)).split('}')[0];
    return Object.fromEntries([...block.matchAll(/--([a-z-]+): (#[0-9a-f]{6});/g)].map(v => [v[1], v[2]]));
}

function contrast_ratio(a, b)
{
    const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
    return (high + 0.05)/(low + 0.05);
}

// The relative luminance of WCAG 2.2.
function luminance(color)
{
    const [r, g, b] = [1, 3, 5].map(function (i) {
        const v = parseInt(color.slice(i, i + 2), 16)/255;
        return (v <= 0.04045) ? v/12.92 : ((v + 0.055)/1.055)**2.4;
    });
    return (0.2126*r) + (0.7152*g) + (0.0722*b);
}
