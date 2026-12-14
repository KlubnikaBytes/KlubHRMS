/**
 * TeamOffice Z900 Protocol & Capability Registry
 *
 * Strictly distinguishes between publicly verified hardware specifications
 * and firmware/SDK details that require physical device inspection or official
 * TeamOffice documentation before enabling live hardware communication.
 */

export const Z900_PROTOCOL_INFO = Object.freeze({
  manufacturer: 'TeamOffice',
  model: 'Z900',
  verifiedHardwareCapabilities: {
    biometrics: ['Face', 'Fingerprint', 'RFID', 'Password'],
    connectivity: ['Wi-Fi', 'TCP/IP', 'USB'],
    offlineBuffer: true,
    cloudPushEcosystem: 'TeamOffice / eTimeOffice Data Push',
  },
  supportedIntegrationModes: [
    {
      id: 'unconfigured',
      name: 'Unconfigured (Verification Pending)',
      description:
        'Default safe mode. Admin APIs and development punch simulator work end-to-end, while raw hardware wire endpoints remain disabled until Z900 firmware settings are verified.',
    },
    {
      id: 'http_push',
      name: 'Direct Wi-Fi HTTP/HTTPS Push',
      description:
        'Z900 connects to office Wi-Fi and pushes attendance payloads directly to this backend over HTTPS.',
    },
    {
      id: 'adms_push',
      name: 'ADMS Cloud Server Push (Pending Firmware Verification)',
      description:
        'ZKTeco-style ADMS HTTP push (/iclock/cdata). Must be verified on the physical Z900 Comm -> Cloud Server menu before enabling.',
    },
    {
      id: 'etimeoffice_cloud',
      name: 'eTimeOffice Cloud API Polling',
      description:
        'If Z900 firmware is locked to eTimeOffice Cloud, the backend polls DownloadPunchData/DownloadPunchDataMCID using tenant API credentials.',
    },
    {
      id: 'lan_sync_agent',
      name: 'Office Wireless LAN Sync Agent',
      description:
        'Optional lightweight local bridge running on the office Wi-Fi/LAN that reads local TCP/SDK logs and forwards authenticated HTTPS batches to this cloud backend.',
    },
  ],
  missingHardwareRequirements: [
    'Confirm on the physical Z900 admin menu (Comm. Settings -> Cloud Server / ADMS) whether custom Domain/URL push is unlocked or locked to eTimeOffice.',
    'Confirm exact firmware wire payload format (JSON webhook vs. tab-delimited ADMS ATTLOG) and HTTP endpoint path.',
    'Confirm whether Z900 firmware supports custom HTTP headers/tokens or URL query/secret callback authentication.',
    'Obtain official TeamOffice Z900 SDK/protocol manual from https://downloadpage.etimeoffice.com/ or info@teamoffice.in if using TCP/IP Pull or eTimeOffice Cloud API.',
  ],
});
