#!/usr/bin/env python3
# Draws a made-up receipt lying on a table, for photos.test.js.
#
#   receipt_photo.py <out.jpg> <scale> <url or -> <line>...
import sys

import cv2
import numpy

TABLE = (70, 120, 165)
PAPER = (246, 247, 247)
INK = (25, 25, 25)


def main():
    out, scale, url = sys.argv[1], float(sys.argv[2]), sys.argv[3]
    # Small, because a photo with no QR is searched for one at up to three
    # times its size.
    width, height = int(800 * scale), int(1090 * scale)
    left, top, right, bottom = int(width * 0.28), int(height * 0.06), int(width * 0.72), int(height * 0.94)

    grain = numpy.random.default_rng(1).integers(-9, 9, (height, width, 1))
    image = numpy.clip(numpy.full((height, width, 3), TABLE) + grain, 0, 255).astype(numpy.uint8)
    image[top:bottom, left:right] = PAPER

    for i, line in enumerate(sys.argv[4:]):
        at = (left + int(18 * scale), top + int((44 + 33 * i) * scale))
        cv2.putText(image, line, at, cv2.FONT_HERSHEY_SIMPLEX, 0.66 * scale, INK, max(1, round(1.5 * scale)), cv2.LINE_AA)

    if url != '-':
        side = (right - left) * 6 // 10
        code = cv2.resize(cv2.QRCodeEncoder_create().encode(url), (side, side), interpolation=cv2.INTER_NEAREST)
        x, y = (left + right - side) // 2, bottom - side - int(30 * scale)
        image[y:y + side, x:x + side] = cv2.cvtColor(code, cv2.COLOR_GRAY2BGR)

    cv2.imwrite(out, image)


if __name__ == '__main__':
    main()
