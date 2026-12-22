# Server

Needs Node.js and docker, or podman with its `docker` command (the package
`podman-docker`).

One-time: `bin/configure` installs what is missing: the tools the scripts call
(`curl`, `moreutils`, `unzip` and `zip`; on Debian and Ubuntu, with `sudo`, whose
password it asks for at the start), the npm dependencies and the apk build
toolchain (JDK 25 + Android build-tools/platform, ~620 MB in
`src/android/toolchain/`). Then `bin/build` builds the `receipt-camera` image and
runs `bin/self-check` on it: an image that fails is not started by `bin/run`.

`bin/run` starts the http server and the receipt parser together in the
current directory, inside the image, on the laptop's own network; Ctrl-C stops
both. The files it writes belong to you. Server only:
`node /path/to/receipt-camera/src/http/index.js`. Photos are saved to the
directory you start it from, or to an explicit folder: `node index.js
~/Documents/receipts`. Different port: `PORT=9000 node index.js`. The startup
log prints the URL(s) to open on the phone.

Receipt segmentation explicitly uses rembg's `u2net` model. Recent rembg
versions default to the heavier `bria-rmbg`; upgrading rembg should not silently
change the receipt model. To compare another model, run
`REMBG_MODEL=bria-rmbg bin/run`. A model may download on its first use.

The parser logs elapsed time for segmentation, perspective correction, QR
decoding, OCR, and MEV lookup. Save a session log with
`bin/run 2>&1 | tee parser.log`.

Startup requires working rembg, both native QR scanners (WeChat and zxing-cpp)
and tesseract with Romanian and English. Before the upload server opens, the
parser runs the selected rembg model on a small test image, makes each native
scanner decode a bundled QR and loads both languages. A missing command, broken
backend, unusable model, or failed decoder check exits with an error and
installation guidance. Direct parser and server startup also perform the checks.
Run only the checks with `node src/parser/index.js --check-dependencies`.

Install the Python dependencies in the environment used by `python3` and
`rembg`: `python3 -m pip install 'rembg[cpu,cli]' opencv-contrib-python-headless zxing-cpp`.
Use a virtual environment if your Python installation requires one. Use the
contrib OpenCV wheel instead of the plain wheel; they share the `cv2` module.
ImageMagick must also be installed, and tesseract with both languages
(`tesseract-ocr`, `tesseract-ocr-ron`, `tesseract-ocr-eng`). The initial model
check allows up to two minutes for loading/downloading; rerun after fixing a
reported failure.

## As a service

A service manager runs the image as is, without `bin/run`:

    docker run -p 8080:8080 -v ~/Documents/receipts:/app/data -e TZ=Europe/Chisinau --userns=keep-id receipt-camera

With docker, `-u "$(id -u):$(id -g)"` replaces `--userns=keep-id`. The receipts
folder is the `/app/data` volume and `PORT` is the listening port. `TZ` is the
time zone the photos are named in; without it they carry UTC. The port
opens about 6 s after the start, once the startup checks pass. SIGTERM stops
it at once. A photo cut off mid-parse is parsed again on the next start, so
the service can be stopped whenever it is idle. Run one instance per folder:
two parsers on one folder race on `.receipts_state.json`. Behind `-p`, the
startup log prints the container's address, not the one the phone opens.

## Tests

`bin/test` runs every suite: the server's, the page's and the parser's in the
image `bin/build` makes, the app's with the toolchain `bin/configure` installs.
A push to GitHub runs the same three scripts on a fresh machine
(`.github/workflows/tests.yml`), and a red cross at the commit says that one of
them failed.
