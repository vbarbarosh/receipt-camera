const PAUSES_MS = [2000, 5000, 10000, 20000, 30000];

// The photos on their way to the laptop. Each stays in the store until the
// laptop has said "saved"; when it does not answer, the first photo is tried
// again by itself, the pauses growing, and the others wait behind it in their
// order. One that the laptop refuses is set aside, for asking again is no use.
//
// store: add(blob), first() -> {id, blob} or null, remove(id), refuse(id, message), count(), memory_count()
// send(blob): resolves with the laptop's answer; rejects, with is_refusal set when it was a refusal
// on_change({state, waiting, in_memory, answer, message}): state is sending, saved, waiting or refused;
// in_memory of the waiting photos are gone if the page is closed
function make_outbox({store, send, on_change})
{
    let failed_count = 0;
    let is_sending = false;
    let timer = null;

    return {add, resume};

    // All of them kept before the first is sent.
    async function add(blobs) {
        for (const blob of blobs) {
            await store.add(blob);
        }
        await resume();
    }

    // Now, not at the end of the pause: a new photo, the page opened again.
    async function resume() {
        if (is_sending) {
            return;
        }
        is_sending = true;
        clearTimeout(timer);
        try {
            while (await photo_send_first()) {
                failed_count = 0;
            }
        }
        finally {
            is_sending = false;
        }
    }

    // False when there is nothing to send, or no answer.
    async function photo_send_first() {
        const photo = await store.first();
        if (photo === null) {
            return false;
        }
        await emit_change({state: 'sending'});

        let answer = null;
        try {
            answer = await send(photo.blob);
        }
        catch (error) {
            return photo_send_recover(photo, error);
        }
        await store.remove(photo.id);
        await emit_change({state: 'saved', answer});
        return true;
    }

    async function photo_send_recover(photo, error) {
        if (error.is_refusal) {
            await store.refuse(photo.id, error.message);
            await emit_change({state: 'refused', message: error.message});
            return true;
        }
        timer = setTimeout(resume, PAUSES_MS[Math.min(failed_count, PAUSES_MS.length - 1)]);
        failed_count += 1;
        await emit_change({state: 'waiting', message: error.message});
        return false;
    }

    async function emit_change(change) {
        on_change({...change, waiting: await store.count(), in_memory: await store.memory_count()});
    }
}

export default make_outbox;
