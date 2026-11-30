// -----------------------------------------------------------------------------
// Parsing of the raw TOS payloads into one plain snapshot of the NAS.
//
// Shapes follow the captures of the Home Assistant "TerraMaster NAS"
// integration: every answer is wrapped as `{ is_login, code, msg, data }`,
// temperatures read "44°C/111°F", sizes `{ value, unit }` or "4096.0 MB", and
// the monitor endpoints return a series whose LAST sample is the current one.
// Every parser tolerates a missing or malformed field (null), so one firmware
// change never breaks the whole refresh.
// -----------------------------------------------------------------------------

const UNIT_MULTIPLIER = {
  B: 1,
  KB: 1024,
  MB: 1024 ** 2,
  GB: 1024 ** 3,
  TB: 1024 ** 4,
  PB: 1024 ** 5,
};

const FRIENDLY_NAMES = { storagepool: 'Storage Pool', lvm: 'Volume', volume: 'Volume' };

// Fan presets of the TOS web interface: mode -> hardware setting.
export const FAN_MODES = {
  auto: { is_auto: true, level: -1 },
  low: { is_auto: false, level: 0 },
  medium: { is_auto: false, level: 4 },
  full: { is_auto: false, level: 8 },
};

const unwrap = (payload) =>
  payload !== null && typeof payload === 'object' && 'data' in payload ? payload.data : payload;

const toNumber = (value) => {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

/** "44°C/111°F" (or a bare number) -> 44 */
export function parseTemperature(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value !== 'string') {
    return null;
  }
  const match =
    value.match(/(-?\d+(?:\.\d+)?)\s*°?\s*C/i) ?? value.match(/^\s*(-?\d+(?:\.\d+)?)\s*$/);
  return match ? Number(match[1]) : null;
}

/** `{ value: 12, unit: "GB" }` -> bytes */
export function parseSize(value) {
  if (value === null || typeof value !== 'object') {
    return null;
  }
  const raw = toNumber(value.value);
  const multiplier = UNIT_MULTIPLIER[String(value.unit ?? 'B').toUpperCase()];
  return raw === null || multiplier === undefined ? null : Math.round(raw * multiplier);
}

/** "4096.0 MB" -> bytes */
export function parseSizeString(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const match = value.match(/([\d.]+)\s*([KMGTP]?B)/i);
  if (!match) {
    return null;
  }
  return Math.round(Number(match[1]) * UNIT_MULTIPLIER[match[2].toUpperCase()]);
}

/** Newest value of a `[[index, value], ...]` monitor series. */
export function latestSample(series) {
  if (!Array.isArray(series) || series.length === 0) {
    return null;
  }
  const last = series.at(-1);
  return Array.isArray(last) && last.length >= 2 ? toNumber(last[1]) : null;
}

/** "${global,storagepool}1" -> "Storage Pool 1" */
export function resolveName(showName, fallback = '') {
  if (typeof showName !== 'string' || showName.length === 0) {
    return fallback;
  }
  const match = showName.match(/^\$\{[^,]+,([^}]+)\}(.*)$/);
  if (!match) {
    return showName;
  }
  const [, token, suffix] = match;
  const friendly =
    FRIENDLY_NAMES[token] ??
    token.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
  return `${friendly} ${suffix}`.trim();
}

/** Fan preset matching a hardware reading; trust `is_auto` before `level`. */
export function fanModeOf(fan) {
  if (!fan || typeof fan !== 'object') {
    return null;
  }
  if (fan.is_auto === true) {
    return 'auto';
  }
  const level = toNumber(fan.level);
  if (level === null) {
    return null;
  }
  if (level <= 2) {
    return 'low';
  }
  return level <= 6 ? 'medium' : 'full';
}

/** MAC address as 12 lowercase hex digits, or null. */
export function normalizeMac(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const hex = value.toLowerCase().replace(/[^0-9a-f]/g, '');
  return hex.length === 12 && hex !== '000000000000' ? hex : null;
}

/** Merge GetDiskStatus (health, temperature) and GetDiskListData (model). */
export function buildDisks(status, listing) {
  const models = new Map();
  for (const entry of asList(unwrap(listing))) {
    if (entry?.device) {
      models.set(String(entry.device), entry.model ?? null);
    }
  }
  const disks = [];
  for (const entry of asList(unwrap(status))) {
    if (!entry || !entry.device || typeof entry.name !== 'string') {
      continue;
    }
    // An empty bay reports an "unknown disk": not a drive.
    if (entry.name.trim() === '' || entry.name.toLowerCase() === 'unknown disk') {
      continue;
    }
    const device = String(entry.device);
    const statusCode = toNumber(entry.status);
    disks.push({
      name: entry.name,
      device,
      slot: toNumber(entry.slot),
      serial: typeof entry.serial === 'string' && entry.serial.trim() ? entry.serial.trim() : null,
      model: models.get(device) ?? null,
      temperature: parseTemperature(entry.temperature),
      powerOnHours: toNumber(entry.power_on_hours),
      status: statusCode,
      // GetDiskStatus.status: 0 = healthy, for every bay.
      healthy: statusCode === null ? null : statusCode === 0,
    });
  }
  return disks.sort((a, b) => a.name.localeCompare(b.name));
}

export function buildVolumes(payload) {
  const data = unwrap(payload);
  if (!data || typeof data !== 'object') {
    return [];
  }
  const volumes = [];
  for (const [uuid, entry] of Object.entries(data)) {
    if (!entry || typeof entry !== 'object') {
      continue;
    }
    const total = parseSize(entry.total);
    const used = parseSize(entry.used);
    let available = parseSize(entry.available);
    if (available === null && total !== null && used !== null) {
      available = Math.max(total - used, 0);
    }
    let usage = toNumber(entry.usage);
    if (usage === null && total && used !== null) {
      usage = (used / total) * 100;
    }
    volumes.push({
      uuid,
      name: resolveName(entry.show_name, entry.name ?? uuid),
      total,
      used,
      available,
      usage: usage === null ? null : Math.round(usage * 10) / 10,
    });
  }
  return volumes.sort((a, b) => a.name.localeCompare(b.name));
}

export function buildInterfaces(payload) {
  return asList(unwrap(payload))
    .filter((entry) => entry && typeof entry === 'object')
    .map((entry) => {
      const speed = typeof entry.speed === 'string' ? entry.speed.match(/(\d+)/) : null;
      return {
        name: entry.eth ?? entry.name ?? 'unknown',
        ip: entry.ipaddress ?? null,
        mac: normalizeMac(entry.mac ?? entry.mac_address ?? entry.macaddr ?? entry.hwaddr),
        speedMbps: speed ? Number(speed[1]) : null,
        hasGateway: entry.ip4_gw_state === true,
      };
    });
}

export function buildSystem(payload) {
  let tosVersion = null;
  let uptimeSeconds = null;
  for (const item of asList(unwrap(payload))) {
    const label = Array.isArray(item?.label) ? item.label : [item?.label];
    if (label.includes('TOSversion')) {
      tosVersion = item.value == null ? null : String(item.value);
    } else if (label.includes('startTime')) {
      uptimeSeconds = toNumber(item.value);
    }
  }
  return { tosVersion, uptimeSeconds };
}

export function buildCpuPercent(payload) {
  const data = unwrap(payload);
  return data && typeof data === 'object' ? latestSample(data.cpu) : null;
}

export function buildMemory(payload) {
  const data = unwrap(payload);
  if (!data || typeof data !== 'object') {
    return { percent: null, used: null, total: null };
  }
  return {
    // The key really is spelled `RealtimeUsage.mem`.
    percent: latestSample(data.RealtimeUsage?.mem),
    used: parseSizeString(data.Memory?.used),
    total: parseSizeString(data.Memory?.total),
  };
}

function asList(value) {
  if (Array.isArray(value)) {
    return value;
  }
  return value && typeof value === 'object' ? [value] : [];
}

/**
 * Turn the raw answers of one refresh into the NAS snapshot every other
 * module reads. `host` is the configured address: the identity fallback when
 * the NAS reports no MAC address.
 */
export function buildSnapshot(raw, host) {
  const hardware = unwrap(raw.hardware) ?? {};
  const temperatures = unwrap(raw.temperature) ?? {};
  const overview = unwrap(raw.overview) ?? {};
  const processor = unwrap(raw.processor) ?? {};
  const interfaces = buildInterfaces(raw.network);
  const disks = buildDisks(raw.diskStatus, raw.diskList);
  const memory = buildMemory(raw.memory);
  const diskTemperatures = disks.map((disk) => disk.temperature).filter((t) => t !== null);
  return {
    identity: nasIdentity(interfaces, host),
    model: typeof overview.model === 'string' && overview.model ? overview.model : null,
    deviceName:
      typeof overview.device_name === 'string' && overview.device_name
        ? overview.device_name
        : null,
    processor: typeof processor.Processor === 'string' ? processor.Processor : null,
    ...buildSystem(raw.system),
    // Kept as received: a fan mode change writes the whole object back.
    hardware,
    fanMode: fanModeOf(hardware.fan),
    fanRpm: toNumber(temperatures.fan_speed),
    cpuTemperature: parseTemperature(temperatures.cpu_temperature),
    systemTemperature: parseTemperature(temperatures.sys_temperature),
    cpuPercent: buildCpuPercent(raw.cpu),
    memoryPercent: memory.percent,
    memoryUsed: memory.used,
    memoryTotal: memory.total,
    disks,
    volumes: buildVolumes(raw.volumes),
    interfaces,
    maxDiskTemperature: diskTemperatures.length > 0 ? Math.max(...diskTemperatures) : null,
  };
}

/**
 * Stable identity of the NAS for its Gladys external ids: the MAC address of
 * its first network interface (sorted by name, so the choice never depends on
 * the answer order), or the configured host when TOS exposes no MAC.
 */
export function nasIdentity(interfaces, host) {
  const withMac = interfaces
    .filter((entry) => entry.mac)
    .sort((a, b) => String(a.name).localeCompare(String(b.name)));
  if (withMac.length > 0) {
    return withMac[0].mac;
  }
  return String(host)
    .toLowerCase()
    .replace(/[^a-z0-9.-]/g, '-');
}
