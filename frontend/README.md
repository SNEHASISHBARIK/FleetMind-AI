# FleetMind frontend

See the [root setup guide](../README.md) for the API, database, local AI service and environment variables.

Run `npm run dev` from this directory after setup. Use `npm test`, `npm run lint` and `npm run build` to verify changes.

- `src/App.jsx` registers public and authenticated routes. Keep sidebar links and search entries in `src/constants/navigation.js`.
- `src/components/layout/` contains the responsive shell, navigation and live notification provider.
- `src/pages/` contains route screens. Protected pages load on demand.
- `src/services/authSession.js` owns session state. Feature API modules use its authorized request helper.
- `src/hooks/` holds shared data loading and session hooks. `src/utils/` holds reusable formatting and export helpers.

Keep server credentials out of client code and browser environment variables.
