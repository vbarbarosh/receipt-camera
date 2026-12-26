# Receipt Camera: http upload server + receipt parser, serving the Android app
# built from src/android/ in the same image. bin/build builds it.
#
#   docker build -t receipt-camera .
#   docker run --rm -p 8080:8080 -v ~/Documents/receipts:/app/data receipt-camera
#
# Photos and parsed receipts land in /app/data. PORT changes the listening port.
# The container runs as the unprivileged "node" user (uid 1000). When the
# mounted folder belongs to another uid, add --user "$(id -u):$(id -g)"
# (docker) or --userns=keep-id (podman).
#
# Both base images are named by digest, so that every build starts from the same
# one; a newer one is a new line here. Debian's own packages are the build day's.

# ---- stage 1: the apk (JDK 25 + Android build-tools, downloaded by bin/configure)
#
# Signed with src/android/keystore, which bin/configure has prepared. A docker
# build without that file signs with a key of its own, and a phone that has the
# app refuses this one as an update.

FROM debian:trixie-slim@sha256:faa19aad47c2bab02ff384beff2e98af8a452d6a089015a639b502e123d48979 AS apk

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl unzip zip \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app/src/android
# The toolchain layer only depends on bin/configure, so a source change
# rebuilds the apk without downloading the toolchain again.
COPY src/android/bin/configure bin/configure
RUN bin/configure --toolchain-only
COPY src/android/ ./
RUN if [ ! -e keystore ]; then bin/sign --configure; fi && bin/build

# ---- stage 2: the server

FROM node:26.15.1-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e

# convert (ImageMagick), tesseract with ron+eng, python3 for rembg and the
# native QR scanners. Debian's python is externally managed, so the python
# packages go to a venv that is first on PATH.
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        imagemagick \
        python3 \
        python3-venv \
        tesseract-ocr \
        tesseract-ocr-eng \
        tesseract-ocr-ron \
    && rm -rf /var/lib/apt/lists/*

ENV PATH=/opt/venv/bin:$PATH
COPY src/parser/constraints.txt /opt/constraints.txt
RUN python3 -m venv /opt/venv \
    && pip install --no-cache-dir --constraint /opt/constraints.txt \
        'rembg[cpu,cli]==2.0.87' \
        opencv-contrib-python-headless==5.0.0.93 \
        zxing-cpp==3.1.1

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev \
    && npm cache clean --force

COPY bin/ bin/
COPY config/ config/
COPY src/run.js src/run.js
COPY src/helpers/ src/helpers/
COPY src/http/ src/http/
COPY src/parser/ src/parser/
COPY --from=apk /app/src/android/receipt-camera.apk src/http/public/receipt-camera.apk
COPY --from=apk /app/src/android/apk-version.txt src/http/public/apk-version.txt

# Importing rembg JIT-compiles pymatting's numba functions, ~50 s per fresh
# process, and the compiled cache needs a writable directory, which depends
# on --user. The parser never uses alpha matting, the only user of that code,
# so the JIT is off: the import drops to ~4 s and every start is the same.
ENV NUMBA_DISABLE_JIT=1

# Download the u2net model now and run the same startup checks bin/run runs,
# so a container start downloads nothing and a broken image fails the build.
# U2NET_HOME keeps the model out of $HOME, which depends on --user.
ENV U2NET_HOME=/app/models
RUN mkdir -p data "$U2NET_HOME" \
    && node src/parser/index.js --check-dependencies \
    && chown -R node:node data "$U2NET_HOME" \
    && chmod -R a+rX "$U2NET_HOME"

USER node
ENV PORT=8080
EXPOSE 8080
VOLUME /app/data
WORKDIR /app/data
CMD ["node", "/app/src/run.js"]
