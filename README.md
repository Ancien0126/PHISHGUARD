# PHISHGUARD

PhishGuard frontend.

## Local preview

Run the included development server from the repository root:

```powershell
python dev_server.py
```

Then open `http://127.0.0.1:4173/`.

The development server proxies `/api/` requests to the deployed API so the
browser can test the complete flow without cross-origin restrictions. A plain
`python -m http.server` serves the static files but cannot proxy API requests.
