# 0005. Run one persistent service and target the local Docker Engine

One Node.js service manages Docker resources, collects metrics and stores history. Temporary scan jobs reuse the application image. This reduces the number of persistent containers from seven to one.

The service connects to the mounted local Docker Engine through its socket. Remote contexts are unsupported. The socket grants broad control over the Engine, even when mounted read-only. [Packaging](../Packaging.md)
