FROM debian:bookworm-slim@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e AS base

FROM base AS build
WORKDIR /app
ENV UV_PYTHON_INSTALL_DIR=/opt/python \
    UV_NO_CACHE=1 \
    UV_NO_PROGRESS=1 \
    UV_PYTHON_DOWNLOADS=automatic \
    PATH="/opt/node/bin:/opt/bin:$PATH"

RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl xz-utils \
    && rm -rf /var/lib/apt/lists/*

COPY .tool-versions .python-version pyproject.toml uv.lock package.json ./
RUN set -eu; \
    uv_pin="$(awk '$1 == "uv" {print $2}' .tool-versions)"; \
    node_pin="$(awk '$1 == "nodejs" {print $2}' .tool-versions)"; \
    python_pin="$(cat .python-version)"; \
    curl -fsSL "https://astral.sh/uv/$uv_pin/install.sh" -o /tmp/install-uv.sh; \
    UV_UNMANAGED_INSTALL=/opt/bin sh /tmp/install-uv.sh; \
    test "$(uv --version | cut -d ' ' -f 2)" = "$uv_pin"; \
    case "$(dpkg --print-architecture)" in \
        amd64) node_arch=x64 ;; \
        arm64) node_arch=arm64 ;; \
        *) echo "Unsupported image architecture" >&2; exit 1 ;; \
    esac; \
    archive="node-v$node_pin-linux-$node_arch.tar.xz"; \
    url="https://nodejs.org/dist/v$node_pin"; \
    cd /tmp; \
    curl -fsSLO "$url/$archive"; \
    curl -fsSLO "$url/SHASUMS256.txt"; \
    awk -v file="$archive" '$2 == file' SHASUMS256.txt | sha256sum -c -; \
    mkdir -p /opt/node; \
    tar -xJf "$archive" -C /opt/node --strip-components=1; \
    test "$(node --version)" = "v$node_pin"; \
    rm "$archive" SHASUMS256.txt install-uv.sh; \
    cd /app; \
    uv sync --locked --no-dev; \
    .venv/bin/python -c 'import sys, sysconfig; assert ".".join(map(str, sys.version_info[:len(sys.argv[1].split("."))])) == sys.argv[1] and sys.implementation.name == "cpython" and sys.version_info.releaselevel == "final" and not sysconfig.get_config_var("Py_GIL_DISABLED")' "$python_pin"

COPY scripts/site.py scripts/site.py
COPY index.html style.css ./
COPY src/ src/
COPY assets/ assets/
COPY config/ config/
COPY lessons/ lessons/
RUN .venv/bin/python scripts/site.py catalog \
    && node --input-type=module -e 'import { BUNDLED_LESSONS } from "./generated/lesson-catalog.js"; if (!BUNDLED_LESSONS.length) process.exit(1)' \
    && .venv/bin/python scripts/site.py build --backend --output /app/_backend_site

FROM base AS runtime
WORKDIR /app
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
COPY --from=build /opt/python/ /opt/python/
COPY --from=build /app/.venv/ /app/.venv/
COPY --from=build /app/_backend_site/ /app/_backend_site/
COPY --from=build /opt/node/bin/node /usr/local/bin/node
COPY scripts/site.py scripts/validate-lesson.mjs scripts/
COPY backend/ backend/
CMD ["sh", "-c", "exec /app/.venv/bin/python -m uvicorn backend.app:create_app --factory --host 0.0.0.0 --port \"${PORT:-8000}\" --workers 1 --no-proxy-headers"]
