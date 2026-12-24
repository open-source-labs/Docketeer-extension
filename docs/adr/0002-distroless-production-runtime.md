# 0002. Package the production service on a pinned Distroless Node runtime

The production image uses a digest-pinned Distroless Node runtime. Separate build stages keep compilers, shells and package managers out of the installed service. The development image includes the tools needed to run Vite.

Node embeds its own copy of OpenSSL. A Debian library update alone can leave that copy at an older version. [Dockerfile](../../extension/dockerfile.prod)
