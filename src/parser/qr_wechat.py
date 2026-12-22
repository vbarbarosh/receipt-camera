#!/usr/bin/env python3
# Native fiscal-QR decoders, called by index.js ahead of its jsQR/ZXing sweep.
#
# Two scanners, because they fail on different receipts:
#
#   WeChat    jsQR and ZXing locate a code by scanning for the 1:1:3:1:1 run
#             that crosses a finder pattern. An under-inked thermal head prints
#             those finders hollow, the run reads as 1:1:1:1:1:1:1, and
#             detection never starts — thresholding alone does not recover it,
#             closing the gaps does (INKED). WeChat finds the code another way
#             and still reads most of those.
#   zxing-cpp the same algorithm as index.js's @zxing/library, but the C++
#             implementation: it reads thermal receipts the JS port gives up on.
#
# Between them they cover every receipt either one can read.
#
#   qr_wechat.py --check            exit 0 when both scanners are available
#   qr_wechat.py [--plain] <image>  print {"url","tl","tr"}, or {"seen": [places]}
#
# A place is where a code was seen though no scanner could read it, a box
# {"x","y","w","h"} with some paper around it: index.js looks closer there.
# --plain leaves the INKED looks out: on a 12 MP photo each takes four seconds.
#
# Needs opencv-contrib-python-headless (plain opencv-python has no
# cv2.wechat_qrcode) and zxing-cpp. WeChat runs without its Caffe models: they
# are optional, and on this corpus the model-free detector reads one receipt
# more than they do.
import json
from pathlib import Path
import sys
from urllib.parse import urlsplit

# the long side WeChat is given, in pixels. It looks at every spot that may be a
# code, and the grain of a 12 MP photo is full of them: over a minute for one
# look, and no code more than at this size
WECHAT_MAX_SIDE = 2000

# scales to feed zxing-cpp, relative to the source; a code missed at one
# sampling grid is often clean at another
SCALES = (0.72, 1.0, 2.0)

# (cut, radius) for a hollow-printed code, tried only when the plain image
# fails: levels stretched, cut near paper white so faint ink is dark, then the
# gaps inside each module closed with a disk of that radius
INKED = ((0.55, 2), (0.55, 3), (0.6, 2), (0.6, 3))


# The fiscal QR is the one that opens the tax service's site, as index.js's
# is_receipt_url() says; a shop's own code on the same paper is passed over.
def is_receipt_url(text):
    try:
        url = urlsplit(text)
        host = url.hostname or ''
    except ValueError:
        return False
    return url.scheme in ('http', 'https') and (host == 'sfs.md' or host.endswith('.sfs.md'))


def hit(url, tl, tr):
    return {'url': url,
            'tl': {'x': float(tl[0]), 'y': float(tl[1])},
            'tr': {'x': float(tr[0]), 'y': float(tr[1])}}


def read_wechat(cv2, image, accept=is_receipt_url):
    scale = min(1.0, WECHAT_MAX_SIDE / max(image.shape))
    scaled = image if scale == 1.0 else cv2.resize(image, None, fx=scale, fy=scale,
                                                   interpolation=cv2.INTER_AREA)
    texts, corners = cv2.wechat_qrcode.WeChatQRCode().detectAndDecode(scaled)
    for text, quad in zip(texts, corners):
        # corners run top-left, top-right, bottom-right, bottom-left in the
        # code's own frame, so tl->tr carries the rotation index.js needs
        if accept(text):
            return hit(text, quad[0] / scale, quad[1] / scale)
    return None


def read_zxing(cv2, zxingcpp, image, accept=is_receipt_url):
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    for scale in SCALES:
        scaled = gray if scale == 1.0 else cv2.resize(gray, None, fx=scale, fy=scale,
                                                      interpolation=cv2.INTER_CUBIC)
        for binarizer in (zxingcpp.Binarizer.LocalAverage, zxingcpp.Binarizer.GlobalHistogram):
            for code in zxingcpp.read_barcodes(scaled, formats=zxingcpp.BarcodeFormat.QRCode,
                                               try_rotate=True, try_downscale=True,
                                               binarizer=binarizer):
                if accept(code.text):
                    at = code.position
                    return hit(code.text,
                               (at.top_left.x / scale, at.top_left.y / scale),
                               (at.top_right.x / scale, at.top_right.y / scale))
    return None


def fill_ink(cv2, numpy, image, cut, radius):
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    lo, hi = numpy.percentile(gray, (2, 99))
    stretched = numpy.clip((gray.astype(numpy.float32) - lo) * 255 / max(hi - lo, 1), 0, 255).astype(numpy.uint8)
    _, bw = cv2.threshold(stretched, int(255 * cut), 255, cv2.THRESH_BINARY)
    disk = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * radius + 1, 2 * radius + 1))
    # white is the foreground to OpenCV: opening it closes the dark modules
    return cv2.cvtColor(cv2.morphologyEx(bw, cv2.MORPH_OPEN, disk), cv2.COLOR_GRAY2BGR)


def variants(cv2, numpy, image, inked=True):
    yield image
    for cut, radius in INKED if inked else ():
        yield fill_ink(cv2, numpy, image, cut, radius)


# No specks, no lines of text, and one place once. A code that was read and is
# not the fiscal one, a shop's own, is no such place.
def places_seen(cv2, numpy, zxingcpp, image):
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    height, width = gray.shape
    read, unread = [], []
    for binarizer in (zxingcpp.Binarizer.LocalAverage, zxingcpp.Binarizer.GlobalHistogram):
        for code in zxingcpp.read_barcodes(gray, formats=zxingcpp.BarcodeFormat.QRCode,
                                           binarizer=binarizer, return_errors=True):
            at = code.position
            quad = [(p.x, p.y) for p in (at.top_left, at.top_right, at.bottom_right, at.bottom_left)]
            (read if code.valid else unread).append(quad)
    found, points = cv2.QRCodeDetector().detect(gray)
    if found:
        unread += [quad.tolist() for quad in points]

    out = []
    known = [(*numpy.min(quad, axis=0), *numpy.max(quad, axis=0)) for quad in read]
    for quad in unread:
        (left, top), (right, bottom) = numpy.min(quad, axis=0), numpy.max(quad, axis=0)
        w, h = right - left, bottom - top
        x, y = (left + right) / 2, (top + bottom) / 2
        if min(w, h) < 60 or max(w, h) > 2 * min(w, h):
            continue
        if any(x0 < x < x1 and y0 < y < y1 for x0, y0, x1, y1 in known):
            continue
        known.append((left, top, right, bottom))
        margin = max(w, h) / 4
        x0, y0 = int(max(left - margin, 0)), int(max(top - margin, 0))
        x1, y1 = int(min(right + margin, width)), int(min(bottom + margin, height))
        out.append({'x': x0, 'y': y0, 'w': x1 - x0, 'h': y1 - y0})
    return out


def main():
    args = sys.argv[1:]
    if not args:
        return 2

    import cv2
    import numpy
    import zxingcpp
    if args[0] == '--check':
        # Decode a known local fixture with each engine. Importing plain
        # OpenCV alone does not establish that WeChat is actually available.
        image = cv2.imread(str(Path(__file__).with_name('fixtures') / 'qr-check.png'))
        if image is None:
            raise RuntimeError('native QR self-test image is missing')
        expected = 'https://receipt-camera.invalid/check'
        for label, read in [('WeChat', lambda: read_wechat(cv2, image, expected.__eq__)),
                            ('zxing-cpp', lambda: read_zxing(cv2, zxingcpp, image, expected.__eq__))]:
            result = read()
            if result is None or result['url'] != expected:
                raise RuntimeError(label + ' failed the QR decode self-test')
        return 0

    image = cv2.imread(args[-1])
    if image is None:
        if not Path(args[-1]).exists():
            return 1
        # a format OpenCV does not know: its straightened copy was asked first
        print(json.dumps({'seen': []}))
        return 0

    for variant in variants(cv2, numpy, image, inked=args[0] != '--plain'):
        for read in (read_wechat, lambda c, i: read_zxing(c, zxingcpp, i)):
            out = read(cv2, variant)
            if out is not None:
                print(json.dumps(out))
                return 0
    print(json.dumps({'seen': places_seen(cv2, numpy, zxingcpp, image)}))
    return 0


if __name__ == '__main__':
    sys.exit(main())
