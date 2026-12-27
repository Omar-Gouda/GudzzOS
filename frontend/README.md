# GudzzOS frontend

This is the React + Vite JavaScript frontend. The full self-hosting, PostgreSQL, authentication, sync, network, backup, and restore guide lives in the [project README](../README.md).

For frontend-only development:

```powershell
cd D:\GudzzOS\frontend
npm install
npm run dev
```

Checks:

```powershell
npm run lint
npm test
npm run build
```

The app stores its browser workspace in IndexedDB (`gudzzos-local-v1`). Its optional API is proxied to `http://127.0.0.1:3001` in Vite development mode.
