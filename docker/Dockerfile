# The native build produces one verified archive containing both Linux targets.
# All RUN steps use the builder's CPU. The target stage only copies files.
ARG ALPINE=alpine:3.25@sha256:deacde40308b959536d03736c06b3d40e090189155a25fe244ec5c606cf9dc2e
FROM --platform=$BUILDPLATFORM ${ALPINE} AS prepare
RUN apk add --no-cache tzdata
WORKDIR /package
COPY hub/dist/SHA256SUMS hub/dist/rootbeat-hub-*-linux.tar.gz /archives/
COPY VERSION /archives/
RUN set -eu; cd /archives; \
    version="$(cat VERSION)"; archive="rootbeat-hub-$version-linux.tar.gz"; \
    awk -v file="$archive" '$2 == file { print }' SHA256SUMS | sha256sum -c -; \
    tar xzf "$archive" --strip-components=1 -C /package; \
    cd /package; sha256sum -cs SHA256SUMS; \
    test -f "web/rootbeat/v$version/rootbeat-agent-linux-amd64"; \
    test -f "web/rootbeat/v$version/rootbeat-agent-linux-arm64"; \
    mkdir /data

FROM ${ALPINE}
ARG TARGETARCH
LABEL org.opencontainers.image.title="RootBeat Hub" \
      org.opencontainers.image.source="https://github.com/eachroot/rootbeat" \
      org.opencontainers.image.description="Self-hosted Linux monitoring with an English and Chinese dashboard"
COPY --from=prepare /usr/share/zoneinfo/ /usr/share/zoneinfo/
COPY --from=prepare /package/rootbeat-hub-linux-${TARGETARCH} /usr/local/bin/rootbeat-hub
COPY --from=prepare /package/LICENSE /opt/rootbeat/LICENSE
COPY --from=prepare /package/licenses/ /opt/rootbeat/licenses/
COPY --from=prepare --chown=65532:65532 /package/web/ /opt/rootbeat/web/
COPY --from=prepare --chown=65532:65532 /data/ /data/
COPY --chmod=755 docker/entrypoint.sh /usr/local/bin/rootbeat-entrypoint
USER 65532:65532
EXPOSE 28081
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:28081/healthz | grep -q '"ok":true' || exit 1
ENTRYPOINT ["/usr/local/bin/rootbeat-entrypoint"]
