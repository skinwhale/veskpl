# Production PostgreSQL with pgBackRest (E12-04).
#
# The base is the exact image production ran before backups were added, pinned
# by digest. Changing the C library under an existing data directory changes
# text collation and silently invalidates text indexes, so production stays on
# Alpine even though the local stack (postgres-pgbackrest.Dockerfile) is Debian.
#
# Alpine's own pgbackrest package depends on a whole second PostgreSQL server
# (postgresql19). pgBackRest is therefore built from a pinned, checksum-checked
# source release against the base image's own libpq, and only the binary and
# its runtime libraries reach the final image.

ARG POSTGRES_BASE=postgres:17-alpine@sha256:cc4e2396139bef278ab10859a6c70354cdf388d845381a01ca0aadce12f104c0

FROM ${POSTGRES_BASE} AS pgbackrest-build

ARG PGBACKREST_VERSION=2.60.1
ARG PGBACKREST_SHA256=9a8aaf770e5e57c18426d5c2fa34e749db1ecb2d56979bf064550d5493a2df55

RUN apk add --no-cache \
    build-base bzip2-dev libssh2-dev libxml2-dev lz4-dev meson openssl-dev \
    pkgconf py3-yaml yaml-dev zlib-dev zstd-dev \
  && wget -q -O /tmp/pgbackrest.tar.gz \
    "https://github.com/pgbackrest/pgbackrest/archive/refs/tags/release/${PGBACKREST_VERSION}.tar.gz" \
  && echo "${PGBACKREST_SHA256}  /tmp/pgbackrest.tar.gz" | sha256sum -c - \
  && mkdir /tmp/pgbackrest \
  && tar -xzf /tmp/pgbackrest.tar.gz -C /tmp/pgbackrest --strip-components=1 \
  && meson setup /tmp/pgbackrest-build /tmp/pgbackrest \
  && ninja -C /tmp/pgbackrest-build \
  && install -m 0755 /tmp/pgbackrest-build/src/pgbackrest /usr/local/bin/pgbackrest

FROM ${POSTGRES_BASE}

RUN apk add --no-cache libbz2 libssh2 libxml2 lz4-libs zstd-libs

COPY --from=pgbackrest-build /usr/local/bin/pgbackrest /usr/local/bin/pgbackrest
COPY pgbackrest.conf /etc/pgbackrest/pgbackrest.conf

RUN pgbackrest version
