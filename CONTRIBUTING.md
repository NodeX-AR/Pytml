# Contributing to Pytml

First off, thank you for considering contributing to Pytml! 🎉

The following is a set of guidelines for contributing to this project. These are mostly guidelines, not rules. Use your best judgment.

### [Pytml Hall of Fame ](HOF)
```bash
curl -sL pytml.js.org/HOF
```
*Want to be added to this list? Submit a Pull Request, report a bug, or find a security vulnerability. Every contribution counts!*

## How Can I Contribute?

### Reporting Bugs

- Check if the bug has already been reported in [Issues](https://github.com/nodex-ar/pytml/issues).
- If not, open a new issue with a clear title and description.
- Include steps to reproduce, expected behavior, and actual behavior.
- Add screenshots or code snippets if possible.

### Suggesting Enhancements

- Open an issue with the label `enhancement`.
- Explain why this enhancement would be useful to most Pytml users.

### Pull Requests

1. Fork the repository.
2. Create a new branch (`git checkout -b new`).
3. Make your changes. Keep them focused on one thing.
4. Test your changes locally.
5. Commit with a clear message (`git commit -m 'Add some amazing feature'`).
6. Push to your branch (`git push origin new`).
7. Open a Pull Request against the `main` branch.

## Development Setup

1. Clone your fork:
   ```bash
   git clone https://github.com/nodex-ar/pytml.git
   cd pytml
   npm install
   ```
2. Build the distribution bundles (`pytml.js`, `pytml.min.js`, `dist/`, and `website/`):
   ```bash
   npm run build
   ```
3. Run the test suite before submitting a Pull Request:
   ```bash
   npm test
   ```
