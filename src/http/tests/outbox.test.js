// The phone page's outbox against a laptop that answers, is silent or refuses:
// no photo leaves the phone before the laptop has said "saved".
const assert = require('node:assert/strict');
const cli = require('@vbarbarosh/node-helpers/src/cli');

const {mock} = require('node:test');

cli(main);

async function main()
{
    mock.timers.enable({apis: ['setTimeout']});
    const {default: make_outbox} = await import('../public/make_outbox.js');
    const {default: make_photo_store} = await import('../public/make_photo_store.js');
    await no_answer_check(make_outbox);
    await order_check(make_outbox);
    await refusal_check(make_outbox);
    await new_photo_check(make_outbox);
    await no_room_check(make_outbox, make_photo_store);
    console.log('Passed: no photo left the phone before it was saved');
}

// Three tries in vain, each pause longer, the photo still on the phone; then
// it is sent by itself.
async function no_answer_check(make_outbox)
{
    const {outbox, laptop, store, states} = setup_make(make_outbox);
    laptop.is_up = false;
    await outbox.add(['a']);
    await pause_pass(2000);
    await pause_pass(5000);
    assert.deepEqual(laptop.asked, ['a', 'a', 'a']);
    assert.deepEqual(store.blobs(), ['a']);
    laptop.is_up = true;
    await pause_pass(9999);
    assert.deepEqual(store.blobs(), ['a']);
    await pause_pass(1);
    assert.deepEqual(store.blobs(), []);
    assert.deepEqual(laptop.saved, ['a']);
    assert.deepEqual(states.filter(v => v !== 'sending'), ['waiting', 'waiting', 'waiting', 'saved']);
}

// One at a time and in their order, though it is asked to go on three times.
async function order_check(make_outbox)
{
    const {outbox, laptop, store} = setup_make(make_outbox);
    await Promise.all([outbox.add(['a', 'b', 'c']), outbox.resume(), outbox.resume()]);
    assert.deepEqual(laptop.saved, ['a', 'b', 'c']);
    assert.equal(laptop.most_at_once, 1);
    assert.deepEqual(store.blobs(), []);
}

// The refused one is set aside, still on the phone, and the next goes on.
async function refusal_check(make_outbox)
{
    const {outbox, laptop, store, states} = setup_make(make_outbox);
    await outbox.add(['too large', 'b']);
    assert.deepEqual(laptop.saved, ['b']);
    assert.deepEqual(store.blobs(), ['too large']);
    assert.equal(await store.count(), 0);
    assert.deepEqual(states, ['sending', 'refused', 'sending', 'saved']);
}

// A new photo does not sit out the pause of the one before it.
async function new_photo_check(make_outbox)
{
    const {outbox, laptop} = setup_make(make_outbox);
    laptop.is_up = false;
    await outbox.add(['a']);
    laptop.is_up = true;
    await outbox.add(['b']);
    assert.deepEqual(laptop.saved, ['a', 'b']);
}

// On a full phone the page's memory holds the photo, and says so.
async function no_room_check(make_outbox, make_photo_store)
{
    globalThis.indexedDB = {open: full_database_open};
    const {outbox, laptop, store, changes} = setup_make(make_outbox, await make_photo_store());
    laptop.is_up = false;
    await outbox.add(['a']);
    assert.deepEqual(changes.at(-1), {state: 'waiting', message: 'no answer', waiting: 1, in_memory: 1});
    laptop.is_up = true;
    await outbox.resume();
    assert.deepEqual(laptop.saved, ['a']);
    assert.equal(await store.count(), 0);
}

function setup_make(make_outbox, store = store_make())
{
    const changes = [];
    const states = [];
    const laptop = {is_up: true, asked: [], saved: [], at_once: 0, most_at_once: 0};
    const outbox = make_outbox({store, send, on_change});
    return {outbox, laptop, store, changes, states};

    function on_change(change) {
        changes.push(change);
        states.push(change.state);
    }

    async function send(blob) {
        laptop.asked.push(blob);
        laptop.at_once += 1;
        laptop.most_at_once = Math.max(laptop.most_at_once, laptop.at_once);
        await null;
        laptop.at_once -= 1;
        if (!laptop.is_up) {
            throw new Error('no answer');
        }
        if (blob === 'too large') {
            throw Object.assign(new Error(blob), {is_refusal: true});
        }
        laptop.saved.push(blob);
        return {saved: `${blob}.jpg`};
    }
}

function store_make()
{
    let next_id = 1;

    const photos = [];
    return {
        add: async function (blob) {
            photos.push({id: next_id++, blob, refused: null});
        },
        remove: async function (id) {
            photos.splice(photos.findIndex(v => v.id === id), 1);
        },
        refuse: async function (id, message) {
            photos.find(v => v.id === id).refused = message;
        },
        first: async function () {
            return photos.find(v => v.refused === null) ?? null;
        },
        count: async function () {
            return photos.filter(v => v.refused === null).length;
        },
        memory_count: async function () {
            return 0;
        },
        blobs: function () {
            return photos.map(v => v.blob);
        },
    };
}

// The browser's database on a phone with no room: the request to add a photo
// succeeds, and then its transaction is broken off.
function full_database_open()
{
    const out = {result: {transaction: full_transaction_make}};
    setImmediate(() => out.onsuccess());
    return out;
}

function full_transaction_make(name, mode)
{
    const out = {error: new Error('QuotaExceededError'), objectStore: full_object_store_make};
    setImmediate(() => (mode === 'readwrite') ? out.onabort() : out.oncomplete());
    return out;
}

function full_object_store_make()
{
    return {
        add: function () {
            return {result: 1};
        },
        getAll: function () {
            return {result: []};
        },
    };
}

async function pause_pass(ms)
{
    mock.timers.tick(ms);
    await new Promise(v => setImmediate(v));
}
