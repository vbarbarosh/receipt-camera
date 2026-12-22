# Android app (one-tap capture)

The web page links to `receipt-camera.apk` — a tiny native Android app (sources
in `src/android/`, rebuilt with `bin/build`, no Gradle needed). It shows a live
viewfinder and takes full-quality stills at one tap per receipt, no confirm
step, uploading to the same server. Install: tap the link on the phone, allow
Chrome to install unknown apps when Android asks (one-time), open, grant camera
access. The first start asks for the laptop's address, the one `bin/run` prints;
the "server" button in the top-right corner changes it later.

The app refuses to start without the server: on launch, and each time it is
taken up again, it fetches `/apk-version.txt` — reachable and current means the
camera opens; unreachable shows a retry screen instead (photos can never be shot
into the void). A laptop that goes away later loses nothing either: each shot
stays on the phone, over a closed app too, until the laptop has saved it. The
open app sends them by itself, and its screen says how many wait. A phone with
no room to keep a shot sends it at once, and says so when that fails.

When the server holds a newer apk, the app offers "Update now": it downloads the
apk itself and opens the system installer — two taps, no browser. Publishing an
update = raise `versionCode` in AndroidManifest.xml, run `bin/build`, start
`bin/run` again: the image holds its own apk. A server run from the sources
offers the app once `receipt-camera.apk` **and** `apk-version.txt` are copied
from `src/android/` into `src/http/public/`.

The first `bin/build` makes the key that signs the app, `src/android/keystore`.
It stays on the laptop and out of git: whoever has it can make an update that the
phone takes for yours. Keep a copy of it, for a phone installs an update only when
the same key signed it; under a new key the app is uninstalled once and installed
again, after it has sent the photos that wait.
