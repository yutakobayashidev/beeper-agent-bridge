FROM debian:trixie-slim
# D-Bus and GLib bindings are only for Bluetooth pairing; Debian's ca-certificates pass the SDK's trust store check.
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 python3-pip python3-setuptools python3-dbus python3-gi \
      python3-cryptography python3-websockets ca-certificates \
 && rm -rf /var/lib/apt/lists/*
# The official Muse Gadget SDK, pinned by commit and archive hash.
RUN printf '%s\n' 'musegadget @ https://github.com/facebookincubator/muse-gadget-sdk/archive/7696fe129f933e944501b7071010f7c6a62ab1d4.tar.gz#subdirectory=linux --hash=sha256:f6b79002095dd5ab973aa4cd730fd4a019125421f544f5e171283d8fe3b36c04' > /tmp/sdk.txt \
 && pip install --no-deps --no-build-isolation --require-hashes --break-system-packages -r /tmp/sdk.txt \
 && rm /tmp/sdk.txt
COPY pyproject.toml /src/
COPY src /src/src
RUN pip install --no-deps --no-build-isolation --break-system-packages /src && rm -rf /src
ENV MUSEGADGET_STATE_DIR=/var/lib/muse-link MUSE_LINK_LISTEN=0.0.0.0:8788
VOLUME /var/lib/muse-link
EXPOSE 8788
ENTRYPOINT ["muse-link"]
CMD ["run"]
