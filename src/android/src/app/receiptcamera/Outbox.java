package app.receiptcamera;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.util.Arrays;
import java.util.Locale;

// The photos on their way to the laptop, files in a folder of the app's own.
// Each stays there until the laptop has said "saved", over a closed app too.
// One thread sends them, the oldest first; with no answer it tries again by
// itself, the pauses growing, and a new photo or nudge() ends a pause. What
// the laptop refuses is set aside: asking again is no use.
final class Outbox
{
    interface Laptop
    {
        // Returns the laptop's answer. Throws Refused when it said no, and
        // anything else when there was no answer.
        String send(byte[] jpeg) throws Exception;
    }

    interface Screen
    {
        void on_sending(int waiting);
        void on_saved(String answer, int waiting);
        void on_waiting(int waiting, Exception error);
        void on_refused(String message, int waiting);
    }

    static final class Refused extends Exception
    {
        Refused(String message)
        {
            super(message);
        }
    }

    private static final long[] pauses_ms = {2000, 5000, 10000, 20000, 30000};

    private final File dir;
    private final Laptop laptop;
    private final Screen screen;
    private boolean nudged = false;
    private boolean running = false;
    private int serial = 0;

    Outbox(File dir, Laptop laptop, Screen screen)
    {
        this.dir = dir;
        this.laptop = laptop;
        this.screen = screen;
    }

    // Written beside its name and renamed to it, so that a photo cut off by a
    // stop is never sent.
    synchronized void add(byte[] jpeg) throws IOException
    {
        dir.mkdirs();
        String name = String.format(Locale.ROOT, "%013d-%04d.jpg", System.currentTimeMillis(), serial++);
        File part = new File(dir, name + ".part");
        try (FileOutputStream out = new FileOutputStream(part)) {
            out.write(jpeg);
            out.getFD().sync();
        } catch (IOException error) {
            part.delete();
            throw error;
        }
        if (!part.renameTo(new File(dir, name)))
            throw new IOException("cannot keep the photo");
        nudge();
    }

    synchronized void nudge()
    {
        nudged = true;
        notifyAll();
    }

    synchronized void start()
    {
        nudge();
        if (running)
            return;
        running = true;
        Thread thread = new Thread(this::run, "outbox");
        thread.setDaemon(true);
        thread.start();
    }

    synchronized void stop()
    {
        running = false;
        notifyAll();
    }

    int waiting()
    {
        return photos().length;
    }

    private File[] photos()
    {
        File[] out = dir.listFiles((folder, name) -> name.endsWith(".jpg"));
        if (out == null)
            return new File[0];
        Arrays.sort(out);
        return out;
    }

    private void run()
    {
        int failed_count = 0;
        while (true) {
            File[] photos = photos();
            if (photos.length == 0) {
                if (!pause(0))
                    return;
                continue;
            }
            Exception error = send(photos[0]);
            if (error == null) {
                failed_count = 0;
                continue;
            }
            screen.on_waiting(waiting(), error);
            if (!pause(pauses_ms[Math.min(failed_count, pauses_ms.length - 1)]))
                return;
            failed_count++;
        }
    }

    // Returns null when the photo is off the queue, else why it is not.
    private Exception send(File photo)
    {
        screen.on_sending(waiting());
        try {
            String answer = laptop.send(Files.readAllBytes(photo.toPath()));
            photo.delete();
            screen.on_saved(answer, waiting());
            return null;
        } catch (Refused refused) {
            photo.renameTo(new File(dir, photo.getName() + ".refused"));
            screen.on_refused(refused.getMessage(), waiting());
            return null;
        } catch (Exception error) {
            return error;
        }
    }

    // Until the time is over (0: no time), a nudge or stop(); false on stop().
    private synchronized boolean pause(long ms)
    {
        long until = System.currentTimeMillis() + ms;
        while (running && !nudged) {
            long left = (ms == 0) ? 0 : until - System.currentTimeMillis();
            if (ms > 0 && left <= 0)
                break;
            try {
                wait(left);
            } catch (InterruptedException error) {
                running = false;
            }
        }
        nudged = false;
        return running;
    }
}
