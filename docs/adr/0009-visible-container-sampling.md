# 0009. Use paced one-shot reads for visible container cards

**Accepted · retrospective · 2026-12-08**

A standard Engine stats read made a newly visible card wait for CPU before it could show memory. Docketeer uses one-shot reads for full container IDs, shows memory immediately, and obtains a second counter for CPU. The scheduler prioritizes new cards, preserves pending reads for cards still visible, and cancels reads when cards leave view. Matching the container ID and execution start time prevents a restarted container from inheriting its old CPU baseline.

One-shot reads can increase request volume. Docketeer retries after one second while waiting for CPU and waits three seconds between completed sweeps once all visible cards have numeric CPU. With six cards, median first memory fell from 2,631 to 51 ms and first CPU from 2,631 to 1,113 ms. Whole-VM load rose by 0.53 percentage points of one logical core. That measured cost justified keeping the faster collector. [Sampler behavior, benchmark method and results](../Modernization.md#live-container-metrics)
