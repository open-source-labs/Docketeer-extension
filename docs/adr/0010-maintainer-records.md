# 0010. Keep current guidance and release evidence in the repository

**Accepted · retrospective · 2026-12-09**

Keeping every experiment in the repository made it difficult to find the current behavior and release gates. Docketeer keeps a short benchmark summary, the methods behind consequential performance decisions, and the manifests, tools, and evidence needed for testing and release. Historical raw runs, obsolete probes, and legacy media go into private local storage. [Benchmark summary](../Modernization.md#measured-impact)

Current behavior belongs in the maintainer guides. A short ADR records the rationale when a decision is expensive to reverse or has lasting consequences for users or maintainers. This keeps the reasoning discoverable without asking readers to reconstruct it from successive experiments. [Contributor guidance](../../CONTRIBUTING.md#architecture-decision-records)
