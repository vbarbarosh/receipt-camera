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
    keyboard_check(html);
    console.log('Passed: the page keeps its promises');
}

// What a tap starts, a key starts too, and a screen reader names it.
function keyboard_check(html)
{
    assert.match(html, /<button id="take" [^]*?Take picture[^]*?<\/button>/);
    assert.match(html, /<button id="next_tap" [^]*?next receipt[^]*?<\/button>/);
}
