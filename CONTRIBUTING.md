# Contributing to Docketeer

First of all, thank you for your contribution.

## Reporting Bugs

Use GitHub issues to report bugs. The [modernization report](docs/Modernization.md) describes the proposed changes and release gates.

## Pull Requests

1. Fork and clone the repository.
2. Create your feature branch. (git checkout -b [my-new-feature])
3. Make sure to cover your code with tests and that your code is linted in accordance with our linting specifications (see coding style below).
4. Commit your changes locally (git commit -m 'Added some feature') and then push to your remote repository.
5. Create a Pull Request.

Note: Any contributions you make will be under the MIT Software License and your submissions are understood to be under the same that covers the project. Please reach out to the team if you have any questions.

## Issues

We use GitHub issues to track public bugs. Please ensure your description is clear and has sufficient instructions to be able to reproduce the issue.

## Architecture decision records

Write a short architecture decision record (ADR) in `docs/adr/` when a choice is costly to reverse or has lasting consequences for users or maintainers. Storage migrations and changes to supported Docker environments are good examples. Record the problem, the alternatives considered, why the project chose this approach, and the tradeoffs a future maintainer should know. Link to existing evidence when it informed the decision.

## Verification

Use Node 26.15.0 LTS (`nvm use`) and the lockfile-installed TypeScript 7.0.2 in each application package. After installing all three locks, run `npm run typecheck` from the root to check the backend and UI without emitting files. Each production build also checks its entire project. See the [verification guide](docs/Testing.md) for current commands and qualification boundaries.

## Coding Style

2 spaces for indentation rather than tabs
80 character line length
Run `npm run lint` after installing the root, backend and UI lockfiles. Oxlint checks JavaScript, TypeScript, React hooks and type-aware rules. The enforced gate allows zero warnings and zero errors.

## License

By contributing, you agree that your contributions will be licensed under Docketeer's MIT License.

### References

This document was adapted from the open-source contribution guidelines for [Facebook's Draft](https://github.com/facebook/draft-js/blob/a9316a723f9e918afde44dea68b5f9f39b7d9b00/CONTRIBUTING.md)
