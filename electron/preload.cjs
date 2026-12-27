const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('wfNexusDesktop', {
  isDesktop: true,
  fetchWorldstate: (options = {}) => ipcRenderer.invoke('wf-nexus:worldstate', {
    lang: options.lang === 'en' ? 'en' : 'zh',
    region: options.region === 'cn' ? 'cn' : 'global',
    fresh: Boolean(options.fresh),
  }),
  getRivenTradeData: () => ipcRenderer.invoke('wf-nexus:riven-trade'),
  fetchWeaponStores: () => ipcRenderer.invoke('wf-nexus:weapon-stores'),
  fetchMarketItems: () => ipcRenderer.invoke('wf-nexus:market-items'),
  fetchMarketOrders: (options = {}) => ipcRenderer.invoke('wf-nexus:market-orders', {
    slug: options.slug,
    platform: options.platform,
    crossplay: options.crossplay === true,
    playerStatus: options.playerStatus === 'online' || options.playerStatus === 'ingame'
      ? options.playerStatus
      : 'all',
    rank: options.rank,
    subtype: options.subtype,
  }),
  getDiagnostics: () => ipcRenderer.invoke('wf-nexus:diagnostics'),
});
