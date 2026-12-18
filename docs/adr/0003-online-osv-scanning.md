# 0003. Discover image packages locally and match advisories through OSV

A temporary worker discovers packages inside the selected image without network access or the Docker socket. With the user’s consent, the backend sends package names, ecosystems and versions to Google OSV.

This saves the disk space needed for a local advisory database. Fresh matches require internet access and can disclose private package names. The scan reports coverage because discovery can miss standalone binaries. [Reading scan results](../Modernization.md#reading-scan-results)
