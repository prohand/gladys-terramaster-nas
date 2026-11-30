# TerraMaster NAS

Monitor a TerraMaster NAS (TOS 6/7) from Gladys, on the local network: CPU and memory load, temperatures, fan speed and mode, drive health and volume usage, with scene triggers, scene actions and a dashboard widget. A port of the Home Assistant "TerraMaster NAS" integration.

_Surveillez votre NAS TerraMaster depuis Gladys, en local._

An external integration for [Gladys Assistant](https://gladysassistant.com), built with the official SDK [`@gladysassistant/integration-sdk`](https://github.com/GladysAssistant/integration-sdk-js) (`^0.16.1`), from the [official JavaScript template](https://github.com/GladysAssistant/integration-template-js).

> TOS has no public API: the integration speaks the protocol of the TOS web interface (`http://<nas>:8181/v2/...`), as reverse-engineered by the Home Assistant integration. A firmware update may change it.

## Install

From Gladys: **Integrations** → external integrations store → **TerraMaster NAS** → **Install**.

User documentation: [English](docs/en.md) · [Français](docs/fr.md) · [Deutsch](docs/de.md) · [Español](docs/es.md).

## Develop

```bash
npm install
npm test
npm run lint
npm run format:check
```

Edit in the browser: https://github.dev/prohand/gladys-terramaster-nas · Open in a codespace: https://codespaces.new/prohand/gladys-terramaster-nas

The Docker image is published by the **Release** workflow as `ghcr.io/prohand/gladys-terramaster-nas:1.0.0`. SDK reference: [SDK README](https://github.com/GladysAssistant/integration-sdk-js#readme). Manifest and release process: [template README](https://github.com/GladysAssistant/integration-template-js#readme).

## License

[Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0)
