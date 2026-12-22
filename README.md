<picture>
  <source media="(prefers-color-scheme: dark)" srcset="img/cover-dark.png">
  <img alt="Receipt Camera" src="img/cover.png">
</picture>

# receipt-camera

Point your phone at a receipt, and a clean, straightened, named copy of the photo lands in a folder on your laptop.

## Quick start

    bin/configure
    bin/build
    cd ~/Documents/receipts
    /path/to/receipt-camera/bin/run

`bin/run` starts the http server and the receipt parser in the current
directory; Ctrl-C stops both. The startup log prints the URL(s) to open on the
phone. No app store: the "app" is a web page served by your laptop, added to
the phone's home screen, and it takes the picture with the phone's own camera
app.

## Documentation

Full documentation: **[docs/](docs)**

* [Server](docs/server.md) — ports, folders, running pieces separately
* [Phone](docs/phone.md) — one-time setup and daily use
* [Android app](docs/android.md) — one-tap capture, updates, keystore
* [Troubleshooting](docs/troubleshooting.md) — a stale page, a laptop out of reach, where to look first

## License

[MIT](LICENSE)
