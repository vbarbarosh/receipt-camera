const DB_NAME = 'receipt-camera';
const STORE_NAME = 'photos';

// Photos kept in the browser's own database, so that they outlive the page:
// a phone short of memory closes it while the camera is open. A photo that the
// phone has no room for, and each one where the database is not allowed, is
// kept in the page's memory: sent from there, but gone with the page.
async function make_photo_store()
{
    const memory = make_memory_store();

    let db = null;
    try {
        db = await make_db_store();
    }
    catch {
        return memory;
    }

    const store_of = id => (id < 0) ? memory : db;
    return {
        add: blob => db.add(blob).catch(() => memory.add(blob)),
        remove: id => store_of(id).remove(id),
        refuse: (id, message) => store_of(id).refuse(id, message),
        first: async () => (await db.first()) ?? (await memory.first()),
        count: async () => (await db.count()) + (await memory.count()),
        memory_count: () => memory.count(),
        refused: async () => [...await db.refused(), ...await memory.refused()],
    };
}

async function make_db_store()
{
    const db = await db_open();
    return {
        add: blob => run('readwrite', v => v.add({blob, refused: null})),
        remove: id => run('readwrite', v => v.delete(id)),
        refuse: async function (id, message) {
            const photo = await run('readonly', v => v.get(id));
            await run('readwrite', v => v.put({id: photo.id, blob: photo.blob, refused: message}));
        },
        first: async () => (await all()).find(v => v.refused === null) ?? null,
        count: async () => (await all()).filter(v => v.refused === null).length,
        refused: async () => (await all()).filter(v => v.refused !== null),
    };

    function all() {
        return run('readonly', v => v.getAll());
    }

    // Done when the whole transaction is: on a full phone it is broken off
    // after the request in it has succeeded.
    function run(mode, action) {
        return new Promise(function (resolve, reject) {
            const transaction = db.transaction(STORE_NAME, mode, {durability: 'strict'});
            const request = action(transaction.objectStore(STORE_NAME));
            transaction.oncomplete = () => resolve(request.result);
            transaction.onabort = () => reject(transaction.error);
        });
    }
}

function db_open()
{
    return new Promise(function (resolve, reject) {
        const request = indexedDB.open(DB_NAME, 1);
        request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME, {keyPath: 'id', autoIncrement: true});
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error('blocked'));
    });
}

// Its ids go down from -1, the database's go up from 1.
function make_memory_store()
{
    let last_id = 0;

    const photo_by_id = new Map();
    const list = () => [...photo_by_id.values()];
    const count = async () => list().filter(v => v.refused === null).length;
    return {
        add: async function (blob) {
            last_id -= 1;
            photo_by_id.set(last_id, {id: last_id, blob, refused: null});
        },
        remove: async id => photo_by_id.delete(id),
        refuse: async function (id, message) {
            photo_by_id.get(id).refused = message;
        },
        first: async () => list().find(v => v.refused === null) ?? null,
        count,
        memory_count: count,
        refused: async () => list().filter(v => v.refused !== null),
    };
}

export default make_photo_store;
