# Docketeer modernization report

Docketeer 21 brings container management, resource monitoring, snapshots and image vulnerability history into one persistent Docker Desktop extension container. The public 20.0.0 stack required seven. Release remains on hold pending security review and qualification.

## What changed

The React UI calls a Node.js backend that talks directly to the local Docker Engine. A worker stores measurements and saved records in SQLite on one volume. This removes six permanent supporting services, the packaged Docker CLI and the mandatory local vulnerability database. Existing installations need a data-safe transition because the new application uses a different storage model. [Storage and recovery](Storage.md)

Image scans use a temporary, network-isolated worker to discover packages. The backend sends package coordinates to Google OSV for advisory matching. This reduces permanent disk use but requires network access for fresh matches, can disclose private package names, and can miss standalone binaries. Failed scans remain visible. Saved-scan comparisons exclude incomplete image pairs when determining which findings appeared or cleared.

The preview puts Images first, with scan progress, severity tables and history. Containers shows network membership and supports configurable creation from an image. Metrics shows CPU, memory, filesystem usage and container health. Its latest preview ranks observed containers by CPU or memory and opens their resource history. Snapshot comparisons highlight changed readings. These UI changes postdate the measurements below.

## Measured impact

The November 28 assessment compared the published 20.0.0 stack with the candidate evaluated on that date. MB and GB below are decimal.

| Measure | Earlier | Candidate | Scope |
|---|---:|---:|---|
| Persistent containers | 7 | 1 | Temporary scan jobs reuse the application image. |
| Cold AMD64 compressed layer payload | 655.05 MB | 82.84 MB | 87.35% smaller for distinct layer bodies. |
| Fresh allocated Linux storage | 3.288 GB | 0.330 GB | 89.97% less on separate empty Linux guests using the same Engine storage model. Installed Desktop size remains unmeasured. |
| Initial HTML-linked JavaScript, gzip | 396,259 B | 99,733 B | 74.83% smaller for entry assets. Routes load additional chunks. |

A separate paired scan-history benchmark reduced median query time from 116.27 ms to 17.53 ms on a 32-record workload. It used the earlier scan-history implementation as its baseline.

## Production security review

On November 29, the production images examined in that review each returned one critical and 15 high OSV matches across 268 queried package coordinates. The findings comprised one critical and four high in glibc, nine high in OpenSSL and two high in the GCC runtime. Debian 13 listed no fixed package for those 16 findings on the review date. The critical glibc finding requires a separate memory-safety flaw. Reachability of one GCC heap operation remains unresolved. Grype independently reported 20 high binary-package matches covering 12 distinct advisories per platform. Both ARM64 and AMD64 were scanned by digest. ARM64 execution used emulation.

**December 1 follow-up.** OpenSSL released 3.5.10 at 9:29 a.m. Eastern. Debian 13 stable still listed 3.5.9, and Node 26.14.0 still embedded 3.5.9. The Node 26 upgrade PR was open without a release milestone. The published Distroless digest still matched Docketeer’s pin, so there was no patched base to adopt or rescan. Verify both the Debian shared library and Node’s bundled copy before qualifying a replacement image. [OpenSSL release](https://github.com/openssl/openssl/releases/tag/openssl-3.5.10) · [Debian tracker](https://security-tracker.debian.org/tracker/source-package/openssl) · [Node 26 upgrade PR](https://github.com/nodejs/node/pull/67939)

## Release blockers

| Before public release | Evidence needed |
|---|---|
| Security | Rebuild the intended shipping revision, rescan both digests and resolve or document a maintainer disposition for outstanding critical and high findings. Check Debian’s shared OpenSSL and Node’s embedded copy. |
| Platform qualification | Verify the final archive on native AMD64 and ARM64. Prior native AMD64 receipts cover an earlier archive. Exercise installed Desktop lifecycle, WebView, SDK transport and data protection on supported platforms, and measure installed storage. |
| SDK and publication | Complete strict SDK multi-platform validation, secure publisher approval, and verify an informed, data-safe transition for existing installations. |

[Packaging and qualification procedure](Packaging.md) · [Verification commands](Testing.md)

## Project history

Andy White contributed image vulnerability visibility and scan history to Team 18 in March 2024. He independently directed the later AI-assisted modernization, setting goals, tradeoffs and verification criteria.
