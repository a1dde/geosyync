# GEOSYNC Web frontend

Vue 3 + TypeScript + Vite field operator client for Field_Node.

## Development

```bash
npm ci
npm run dev -- --host 127.0.0.1
```

## Build and verification

```bash
npm run typecheck
npm test
npm run build
```

The app connects directly to the Field_Node HTTP API. The shared station session is held outside route components and survives navigation. See `../../docs/mobile_station_architecture.md` for the navigation/API contract and Android bridge requirements.
