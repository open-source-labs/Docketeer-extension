# Building Docketeer

Run these commands from the repository root with Docker Buildx installed. Choose image tags you haven’t used locally.

```sh
make build-prod IMAGE=docketeer-local:dev
make build-extension-dev DEV_IMAGE=docketeer-local-development:dev
```

The [Dockerfile](../extension/dockerfile.prod) builds the React dashboard and Node.js backend separately. The production image uses Distroless Node 26 and includes the OSV scanner for the target architecture. The development image uses Debian slim and includes Vite and the application source.

Both images run a single persistent service. Production uses a read-only root filesystem and drops Linux capabilities. Access to the Docker socket still grants control over the local Engine. Temporary scan workers run without network access or the Engine socket.

The production image carries the project license, the Apache 2.0 text for OSV-Scanner and the Docker SDK, and the FIRST CVSS notice in `/backend/licenses/`. Vite lists bundled UI packages and includes their available license texts in `/ui/THIRD-PARTY.md`. Review third-party notices again when changing those inputs.

## Multi-platform archive

Run `make package VERSION=21.0.0` with a Buildx builder that supports OCI export. The command packages the committed source for Linux AMD64 and ARM64 in `out/docketeer-extension.oci.tar`. Move an existing archive before running the command again.

You’ll need Node 26, Python 3, Skopeo and the Docker Desktop extensions CLI. Test the same archive and Git revision on disposable native AMD64 and ARM64 hosts.

On each host, use a multi-platform image store and run `make verify-native VERSION=21.0.0`. This checks the image against the SDK, tests the runtime and scans a sample image. If the SDK needs a registry lookup, set `SDK_VALIDATION_REF` to an immutable staging tag approved by the publisher. Keep both `out/verified-<arch>.json` files. If a check fails, that platform still needs verification.

If your image store supports only one platform, run `make verify-native-local VERSION=21.0.0`. It validates the metadata and runs local checks. The resulting `out/local-<arch>.json` file doesn’t qualify the platform for release.

Before publishing, scan both images in the archive, test installation, updates, backup and removal in Docker Desktop, and get the publisher’s approval.

[Testing the images](Testing.md#testing-docker-images)
