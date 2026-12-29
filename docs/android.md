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

## Signing and updates

Run `bin/configure` before `bin/build`. Every setup signs and verifies a test
APK, even when the Android tools are already installed. A working
`src/android/keystore` stays in place. Keep it private and out of git.

Setup backs up the working key in `~/receipt-camera-signing/keystore`. If that
file holds a different key, setup leaves it alone and saves the checkout's key
in `~/receipt-camera-signing/previous.*`. Repeat runs reuse the same copy and
print its path.

If the checkout's key is missing, unusable or the old public one, setup tries
the main backup, then the older `~/receipt-camera.keystore`. It creates a key
only if neither works. Before replacing a file, setup saves and checks a copy
under `previous.*`. To keep signing with a particular saved key after cleanup,
copy it back to `src/android/keystore` before running `bin/configure`.

If setup reports a new key, Android requires a fresh install. Start the server
and let the installed app send every waiting photo. **Check that the photos
reached the laptop before uninstalling.** Then reinstall from the laptop's page.
