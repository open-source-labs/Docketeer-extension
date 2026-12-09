# 0002. Package the production service on a pinned Distroless Node runtime

**Accepted for Docketeer 21 · retrospective · 2026-11-25**

The original production Dockerfile used Node on Alpine. After an intermediate Debian slim build, Docketeer adopted a digest-pinned Distroless Node runtime. Separate build stages compile the backend and UI. Production receives the runtime, packaged scanner, and application artifacts. Development has its own tooling image. [Production Dockerfile](../../extension/dockerfile.prod)

A maintained runtime keeps shell and package-management tools out of the production image. Hand-assembling a smaller base would make Docketeer responsible for compatible libraries, trust certificates, and package inventory. Maintainers refresh the pin and qualify both platform images, including the libraries embedded in Node as well as Debian package updates. [Production security review](../Modernization.md#production-security-review)
