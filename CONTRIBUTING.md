# Contributing to Docketeer

Report bugs in GitHub Issues. Include your Docker Desktop version, operating system, steps to reproduce the problem and what you expected to happen.

For a pull request, create a branch in your fork, add tests for changed behavior and run `npm run verify` and `npm run typecheck`. See the [testing guide](docs/Testing.md) for setup instructions.

## Architecture decision records

Write a short architecture decision record (ADR) in `docs/adr/` when a choice is costly to reverse or has lasting consequences for users or maintainers. Storage migrations and changes to supported Docker environments are good examples. Record the problem, the alternatives considered, why the project chose this approach, and the tradeoffs a future maintainer should know. Link to existing evidence when it informed the decision.

## Coding Style

2 spaces for indentation rather than tabs
80 character line length
Run `npm run lint` after installing the root, backend and UI lockfiles. Oxlint checks JavaScript, TypeScript, React hooks and type-aware rules. The enforced gate allows zero warnings and zero errors.

## License

By contributing, you agree that your contributions will be licensed under Docketeer's MIT License.

### References

This document was adapted from the open-source contribution guidelines for [Facebook's Draft](https://github.com/facebook/draft-js/blob/a9316a723f9e918afde44dea68b5f9f39b7d9b00/CONTRIBUTING.md)
