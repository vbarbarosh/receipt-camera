const DB_NAME = 'receipt-camera';
const STORE_NAME = 'photos';

// Photos kept in the browser's own database, so that they outlive the page:
// a phone short of memory closes it while the camera is open. A photo that the
// phone has no room for, and each one where the database is not allowed, is
// kept in the page's memory: sent from there, but gone with the page.
async function make_photo_store()
{
    let db = null;

    const memory = make_memory_store();
    try {
        db = await make_db_store();
    }
    catch {
        return memory;
    }

    return {
        add: function (blob) {
            return db.add(blob).catch(() => memory.add(blob));
        },
        remove: function (id) {
            return store_of(id).remove(id);
        },
        refuse: function (id, message) {
            return store_of(id).refuse(id, message);
        },
        first: async function () {
            return (await db.first()) ?? (await memory.first());
        },
        count: async function () {
            return (await db.count()) + (await memory.count());
        },
        memory_count: function () {
            return memory.count();
        },
        refused: async function () {
            return [...await db.refused(), ...await memory.refused()];
        },
    };

    function store_of(id) {
        return (id < 0) ? memory : db;
    }
}

async function make_db_store()
{
    const db = await db_open();
    return {
        add: function (blob) {
            return transaction_run('readwrite', v => v.add({blob, refused: null}));
        },
        remove: function (id) {
            return transaction_run('readwrite', v => v.delete(id));
        },
        refuse: async function (id, message) {
            const photo = await transaction_run('readonly', v => v.get(id));
            await transaction_run('readwrite', v => v.put({id: photo.id, blob: photo.blob, refused: message}));
        },
        first: async function () {
            return (await photos_read()).find(v => v.refused === null) ?? null;
        },
        count: async function () {
            return (await photos_read()).filter(v => v.refused === null).length;
        },
        refused: async function () {
            return (await photos_read()).filter(v => v.refused !== null);
        },
    };

    function photos_read() {
        return transaction_run('readonly', v => v.getAll());
    }

    // Done when the whole transaction is: on a full phone it is broken off
    // after the request in it has succeeded.
    function transaction_run(mode, action) {
        return new Promise(function (resolve, reject) {
            const transaction = db.transaction(STORE_NAME, mode, {durability: 'strict'});
            const request = action(transaction.objectStore(STORE_NAME));
            transaction.oncomplete = function () {
                resolve(request.result);
            };
            transaction.onabort = function () {
                reject(transaction.error);
            };
        });
    }
}

// Its ids go down from -1, the database's go up from 1.
function make_memory_store()
{
    let last_id = 0;

    const photo_by_id = new Map();
    return {
        add: async function (blob) {
            last_id -= 1;
            photo_by_id.set(last_id, {id: last_id, blob, refused: null});
        },
        remove: async function (id) {
            return photo_by_id.delete(id);
        },
        refuse: async function (id, message) {
            photo_by_id.get(id).refused = message;
        },
        first: async function () {
            return photos_read().find(v => v.refused === null) ?? null;
        },
        count: photos_count,
        memory_count: photos_count,
        refused: async function () {
            return photos_read().filter(v => v.refused !== null);
        },
    };

    async function photos_count() {
        return photos_read().filter(v => v.refused === null).length;
    }

    function photos_read() {
        return [...photo_by_id.values()];
    }
}

function db_open()
{
    return new Promise(function (resolve, reject) {
        const request = indexedDB.open(DB_NAME, 1);
        request.onupgradeneeded = function () {
            request.result.createObjectStore(STORE_NAME, {keyPath: 'id', autoIncrement: true});
        };
        request.onsuccess = function () {
            resolve(request.result);
        };
        request.onerror = function () {
            reject(request.error);
        };
        request.onblocked = function () {
            reject(new Error('blocked'));
        };
    });
}

export default make_photo_store;
