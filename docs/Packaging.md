# Building Docketeer

Run these commands from the repository root with Docker Buildx installed. Choose local tags that are free on your machine.

```sh
make build-prod IMAGE=docketeer-local:dev
make build-extension-dev DEV_IMAGE=docketeer-local-development:dev
```

The [Dockerfile](../extension/dockerfile.prod) builds the React dashboard and Node.js backend separately. The production image uses Distroless Node 26 and includes the OSV scanner for the target architecture. The development image uses Debian slim and includes Vite and the application source.

Both images run a single persistent service. Production uses a read-only root filesystem and drops Linux capabilities. Access to the Docker socket still grants control over the local Engine. Temporary scan workers run without network access or the Engine socket.

## Multi-platform archive

Run `make package VERSION=21.0.0` with a Buildx builder that supports OCI export. The command packages the committed source for Linux AMD64 and ARM64 in `out/docketeer-extension.oci.tar`. Move an existing archive before running the command again.

[Testing the images](Testing.md#testing-docker-images)
