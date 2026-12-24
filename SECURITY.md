# Reporting a security issue

Please keep vulnerability details out of public issues and pull requests. Follow the [Open Source Labs security policy](https://github.com/open-source-labs/.github/blob/main/SECURITY.md) to report a problem privately through [GitHub Security Advisories](https://github.com/open-source-labs/Docketeer-extension/security/advisories). If you can’t submit a private report, contact [Open Source Labs](mailto:hello@opensourcelabs.io).

Include the Docketeer and Docker Desktop versions, operating system, impact and steps to reproduce the problem. Remove tokens, credentials and private data from any examples or logs.

## Version coverage

Include the affected release or commit even if you can’t reproduce the issue on the latest version. Docketeer has no published backport schedule for older releases.

## Docker access

Docketeer uses the local Docker socket to manage resources. Only run builds you trust. In browser development, keep the access token private. Anyone with that token and access to the service can control the local Engine.

The temporary scan worker has no network or Docker socket access. When you start an online scan, the backend sends package names, versions and ecosystems to Google OSV. These can include private package names.
