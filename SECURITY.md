# Security Policy

## Supported Versions

Only the `main` branch receives security updates.

## Reporting a Vulnerability

If you discover a security issue in **GeoAtlas**, please **do not open a public issue**.

Report it privately via:
- **GitHub Private Vulnerability Reporting** (preferred): **Security → Advisories → Report a vulnerability** in this repository.
- **Direct contact:** `gonzalojmc@gmail.com`

You can expect an initial acknowledgment within **72 hours**.

## Security Architecture

- **100% client-side, zero runtime dependencies:** no backend, no analytics/tracking, and no third-party JavaScript libraries.
- **Strict Content-Security-Policy (`script-src 'self'`):** no inline scripts, no inline event handlers (`on*=`), and `<meta name="referrer" content="no-referrer">`.
- **Zero DOM-XSS sinks:** all dynamic UI rendering uses safe DOM APIs (`createElement`, `textContent`, `replaceChildren`) and is enforced on every commit via `scripts/verify.mjs` in GitHub Actions.
