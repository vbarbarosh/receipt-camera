package app.receiptcamera;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;

// A laptop that answers, is silent or refuses: no photo leaves the phone
// before the laptop has said "saved".
public final class OutboxTest
{
    private static int checks;

    private final List<String> asked = Collections.synchronizedList(new ArrayList<>());
    private final List<String> saved = Collections.synchronizedList(new ArrayList<>());
    private final List<String> events = Collections.synchronizedList(new ArrayList<>());
    private final File dir;
    private volatile boolean is_up = true;
    private Outbox outbox;

    private OutboxTest() throws Exception
    {
        dir = new File(Files.createTempDirectory("outbox-test").toFile(), "outbox");
        open();
    }

    public static void main(String[] args) throws Exception
    {
        no_answer_check();
        order_check();
        closed_app_check();
        refusal_check();
        half_written_check();
        System.out.println("Passed " + checks + " outbox checks");
    }

    // Kept through every try in vain, then sent by itself.
    private static void no_answer_check() throws Exception
    {
        OutboxTest phone = new OutboxTest();
        phone.is_up = false;
        phone.outbox.add("a".getBytes());
        phone.until(() -> phone.events.contains("waiting 1"));
        check(phone.outbox.waiting() == 1, "a photo with no answer must stay on the phone");
        phone.is_up = true;
        phone.until(() -> phone.saved.size() == 1);
        check(phone.asked.size() == 2, "it must be sent again by itself: " + phone.asked);
        phone.until(() -> phone.outbox.waiting() == 0);
        check(phone.outbox.waiting() == 0, "a saved photo must leave the phone");
    }

    private static void order_check() throws Exception
    {
        OutboxTest phone = new OutboxTest();
        for (String photo : new String[] {"a", "b", "c", "d"})
            phone.outbox.add(photo.getBytes());
        phone.until(() -> phone.saved.size() == 4);
        check(phone.saved.toString().equals("[a, b, c, d]"), "the oldest must go first: " + phone.saved);
        check(phone.asked.size() == 4, "each must be sent once: " + phone.asked);
    }

    // Shot with no laptop, the app closed; opened again when it is back.
    private static void closed_app_check() throws Exception
    {
        OutboxTest phone = new OutboxTest();
        phone.is_up = false;
        phone.outbox.add("a".getBytes());
        phone.outbox.add("b".getBytes());
        phone.until(() -> phone.events.contains("waiting 2"));
        phone.outbox.stop();
        phone.is_up = true;
        phone.open();
        phone.until(() -> phone.saved.size() == 2);
        check(phone.saved.toString().equals("[a, b]"), "photos must outlive the app: " + phone.saved);
    }

    private static void refusal_check() throws Exception
    {
        OutboxTest phone = new OutboxTest();
        phone.outbox.add("too large".getBytes());
        phone.outbox.add("b".getBytes());
        phone.until(() -> phone.saved.size() == 1);
        check(phone.saved.toString().equals("[b]"), "a refused photo must not hold the next");
        check(phone.events.contains("refused too large"), "a refusal must be told: " + phone.events);
        check(phone.asked.size() == 2, "a refused photo must not be sent again: " + phone.asked);
        check(phone.dir.list().length == 1, "a refused photo must stay on the phone");
    }

    private static void half_written_check() throws Exception
    {
        OutboxTest phone = new OutboxTest();
        phone.dir.mkdirs();
        try (FileOutputStream out = new FileOutputStream(new File(phone.dir, "0000000000001-0000.jpg.part"))) {
            out.write("ha".getBytes());
        }
        phone.outbox.add("a".getBytes());
        phone.until(() -> phone.saved.size() == 1);
        check(phone.asked.toString().equals("[a]"), "half a photo must not be sent: " + phone.asked);
    }

    private void open()
    {
        outbox = new Outbox(dir, this::send, new Outbox.Screen() {
            @Override
            public void on_sending(int waiting) {}

            @Override
            public void on_saved(String answer, int waiting)
            {
                events.add("saved " + answer);
            }

            @Override
            public void on_waiting(int waiting, Exception error)
            {
                events.add("waiting " + waiting);
            }

            @Override
            public void on_refused(String message, int waiting)
            {
                events.add("refused " + message);
            }
        });
        outbox.start();
    }

    private String send(byte[] jpeg) throws Exception
    {
        String photo = new String(jpeg);
        asked.add(photo);
        if (!is_up)
            throw new Exception("no answer");
        if (photo.equals("too large"))
            throw new Outbox.Refused(photo);
        saved.add(photo);
        return photo;
    }

    private interface Condition
    {
        boolean holds();
    }

    private void until(Condition condition) throws Exception
    {
        for (int i = 0; i < 400; i++) {
            if (condition.holds())
                return;
            Thread.sleep(20);
        }
        throw new AssertionError("waited 8 s in vain: asked " + asked + ", saved " + saved + ", " + events);
    }

    private static void check(boolean condition, String message)
    {
        checks++;
        if (!condition)
            throw new AssertionError(message);
    }
}
