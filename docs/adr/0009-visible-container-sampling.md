# 0009. Use paced one-shot reads for visible container cards

The Containers page samples up to three visible running containers at once. Newly visible cards get priority. Memory needs one sample, while CPU needs two counters from the same container run. A matching container ID and start time allow reuse of a counter for up to 15 seconds.

The collector waits one second between sweeps while waiting for CPU and three seconds once all visible cards have full IDs and CPU readings. This limits repeated requests while keeping new cards responsive. [Live container metrics](../Modernization.md#live-container-metrics)
