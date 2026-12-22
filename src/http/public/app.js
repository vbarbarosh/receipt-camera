import make_outbox from './make_outbox.js';
import make_photo_store from './make_photo_store.js';
import version from './version.js';

let audio_context = null;
let is_waiting = false;
let photo_store = null;
let saved_count = 0;
let shutter_buffer = null;
let toast_timer = null;

const SEND_TIMEOUT_MS = 60000;

const apk_link = document.getElementById('apk_link');
const file_input = document.getElementById('file_input');
const next = document.getElementById('next');
const next_count = document.getElementById('next_count');
const next_tap = document.getElementById('next_tap');
const refused_list = document.getElementById('refused');
const status = document.getElementById('status');
const take = document.getElementById('take');
const theme_toggle = document.getElementById('theme_toggle');
const toast = document.getElementById('toast');

const refused_item_by_id = new Map();

main();

function main()
{
    // version.js is no file: the server answers with the time the page last changed
    document.getElementById('version').textContent = version;

    // theme: stamped by index.html before the first paint; the toggle saves the choice
    theme_toggle.addEventListener('click', function () {
        const next_theme = (document.documentElement.dataset.theme === 'dark') ? 'light' : 'dark';
        document.documentElement.dataset.theme = next_theme;
        try {
            localStorage.setItem('theme', next_theme);
        }
        catch {
            event_report('theme-save-failed', next_theme);
        }
    });

    take.addEventListener('click', camera_open);
    next_tap.addEventListener('click', camera_open);

    // the tap on a button is the user gesture that unlocks audio for the later save sound
    file_input.addEventListener('click', function () {
        if (audio_context === null) {
            audio_context = new AudioContext();
        }
        if (audio_context.state === 'suspended') {
            audio_context.resume();
        }
    });

    // The camera's photo exists nowhere but in this input: it is kept on the
    // phone first, and sent from there.
    const outbox_opening = outbox_open();
    file_input.addEventListener('change', async function () {
        const files = [...file_input.files];
        file_input.value = '';
        camera_reopen();
        const outbox = await outbox_opening;
        await outbox.add(files);
    });

    document.getElementById('done').addEventListener('click', function () {
        next.hidden = true;
        take.focus();
    });

    event_report('page-loaded', navigator.userAgent);
    shutter_sound_load();
    refresh_apk_link();
}

function camera_open()
{
    file_input.click();
}

// relaunching the camera needs transient user activation; when Chrome denies it,
// the tap-anywhere overlay keeps the loop at one unaimed tap per receipt
function camera_reopen()
{
    try {
        file_input.showPicker();
    }
    catch {
        event_report('auto-reopen-blocked', 'showing tap-anywhere overlay');
        next.hidden = false;
        next_tap.focus();
    }
}

// diagnostics: every event lands in the server console on the laptop

function event_report(name, detail)
{
    const sending = fetch('client-log', {
        body: JSON.stringify({version, event: name, detail}),
        headers: {'content-type': 'application/json'},
        method: 'POST',
    });
    sending.catch(ignore);
}

function ignore()
{
}

// save confirmation sound: the stock Android shutter click (AOSP camera_click.ogg)

async function shutter_sound_load()
{
    try {
        const response = await fetch('shutter.ogg');
        const encoded = await response.arrayBuffer();
        if (audio_context === null) {
            audio_context = new AudioContext();
        }
        shutter_buffer = await audio_context.decodeAudioData(encoded);
    }
    catch {
        event_report('shutter-sound-failed', 'using synthesized click');
    }
}

function shutter_click_play(at, frequency)
{
    const start = audio_context.currentTime + at;
    const length = Math.round(audio_context.sampleRate*0.045);
    const buffer = audio_context.createBuffer(1, length, audio_context.sampleRate);
    const samples = buffer.getChannelData(0);
    for (let i = 0; i < length; ++i) {
        samples[i] = (Math.random()*2 - 1)*(1 - i/length);
    }

    const source = audio_context.createBufferSource();
    source.buffer = buffer;
    const filter = audio_context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = frequency;
    filter.Q.value = 1.5;
    const gain = audio_context.createGain();
    gain.gain.value = 0.8;
    source.connect(filter);
    filter.connect(gain);
    gain.connect(audio_context.destination);
    source.start(start);
}

function shutter_sound_play()
{
    if (audio_context === null) {
        audio_context = new AudioContext();
    }
    if (audio_context.state === 'suspended') {
        audio_context.resume();
    }
    if (shutter_buffer === null) {
        shutter_click_play(0, 2200);
        shutter_click_play(0.07, 1100);
        return;
    }
    const source = audio_context.createBufferSource();
    source.buffer = shutter_buffer;
    source.connect(audio_context.destination);
    source.start();
}

// upload

// Photos of the last time, not sent before the page was closed, go first. The
// laptop is asked again at once when the wifi or the page comes back.
async function outbox_open()
{
    photo_store = await make_photo_store();
    const out = make_outbox({store: photo_store, send: photo_upload, on_change: outbox_change_show});
    window.addEventListener('online', out.resume);
    document.addEventListener('visibilitychange', function () {
        if (!document.hidden) {
            out.resume();
        }
    });
    refresh_refused();
    out.resume();
    return out;
}

async function photo_upload(blob)
{
    const response = await fetch('upload', {
        body: blob,
        headers: {'content-type': blob.type},
        method: 'POST',
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
    const out = await response.json();
    if (out.saved === undefined) {
        // Only the laptop's own no is a refusal: some other machine may answer on its address.
        const error = new Error(out.message);
        error.is_refusal = (response.status >= 400) && (response.status < 500) && (out.request_uid !== undefined);
        throw error;
    }
    return out;
}

function outbox_change_show({state, waiting, in_memory, answer, message})
{
    if (state === 'saved') {
        saved_count += 1;
        shutter_sound_play();
        phone_vibrate(40);
        toast_show(`saved ${answer.saved} · ${answer.kb} kB`);
    }
    if (state === 'refused') {
        event_report('upload-refused', message);
        toast_show(`the laptop refused a photo: ${message}`);
        refresh_refused();
    }
    if ((state === 'waiting') && !is_waiting) {
        event_report('upload-waiting', message);
        phone_vibrate([80, 60, 80]);
    }
    if (state !== 'sending') {
        is_waiting = state === 'waiting';
    }

    const words = [];
    if (saved_count > 0) {
        words.push(`${saved_count} saved`);
    }
    if (is_waiting) {
        words.push((waiting === 1) ? '1 photo waits for the laptop' : `${waiting} photos wait for the laptop`);
        if (in_memory > 0) {
            words.push('keep this page open');
        }
    }
    else if (waiting > 0) {
        words.push((waiting === 1) ? 'sending…' : `sending… ${waiting} to go`);
    }
    const text = words.join(' · ');
    for (const element of [status, next_count]) {
        element.classList.toggle('waiting', is_waiting);
        // The same words written again would be read aloud again, at every try.
        if (element.textContent !== text) {
            element.textContent = text;
        }
    }
}

// A refused photo is still only on this phone: it can be saved to its files.
// The lines already there stay as they are: a line put in is read aloud.
async function refresh_refused()
{
    const photos = await photo_store.refused();
    for (const [id, item] of refused_item_by_id) {
        if (!photos.some(v => v.id === id)) {
            item.remove();
            refused_item_by_id.delete(id);
        }
    }
    for (const photo of photos) {
        if (!refused_item_by_id.has(photo.id)) {
            const item = refused_item_make(photo);
            refused_item_by_id.set(photo.id, item);
            refused_list.append(item);
        }
    }
}

// the link to the app, shown only where the laptop has one to give
async function refresh_apk_link()
{
    try {
        const response = await fetch('apk-version.txt');
        apk_link.hidden = !(Number(await response.text()) > 0);
    }
    catch (error) {
        event_report('no-apk-version', error.message);
    }
}

function refused_item_make(photo)
{
    const link = document.createElement('a');
    link.download = 'receipt.jpg';
    link.href = URL.createObjectURL(photo.blob);
    link.textContent = 'save it to this phone';
    link.addEventListener('click', async function () {
        await photo_store.remove(photo.id);
        setTimeout(refresh_refused, 1000);
    });
    const out = document.createElement('li');
    out.append(`refused by the laptop: ${photo.refused} · `, link);
    return out;
}

function phone_vibrate(pattern)
{
    if (navigator.vibrate) {
        navigator.vibrate(pattern);
    }
}

function toast_show(message)
{
    toast.textContent = message;
    toast.hidden = false;
    toast.classList.add('on');
    clearTimeout(toast_timer);
    toast_timer = setTimeout(() => toast.classList.remove('on'), 1800);
}
