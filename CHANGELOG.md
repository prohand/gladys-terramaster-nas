# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.1.1] - 2026-12-22

- Maintenance release, no functional change.

## [1.1.0] - 2026-11-30

### Added

- First version of the TerraMaster NAS integration, created from the Gladys JavaScript template.
- Local client of the TerraMaster TOS 6/7 web API (encrypted login, session renewal), with no cloud and no TerraMaster account.
- NAS device: CPU and memory usage, CPU, system and hottest-drive temperatures, fan speed, fan mode (controllable), uptime and TOS version.
- One device per drive (temperature, problem, power-on hours) and one per volume (usage, used and free space).
- Overheating protection: the fan goes back to automatic when the hottest drive reaches the configured threshold.
- Scene triggers `disk_problem`, `disk_overheating`, `volume_almost_full`, `nas_offline` and `nas_online`.
- Scene actions `set_fan_mode` and `refresh_nas`, and the `test_connection` configuration action.
- Dashboard widget `nas_status`: live load and temperatures, connection, fan, drives, volumes, refresh and fan buttons.
- Documentation in English, French, German and Spanish, and the cover image.

### Changed

- Checked `@gladysassistant/integration-sdk`: `^0.16.1` is its latest release.

### Removed

- The example devices, weather provider and demo widget of the template.

[Unreleased]: https://github.com/prohand/gladys-terramaster-nas/compare/v1.1.1...HEAD
[1.1.1]: https://github.com/prohand/gladys-terramaster-nas/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/prohand/gladys-terramaster-nas/releases/tag/v1.1.0
